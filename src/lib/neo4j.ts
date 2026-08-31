import neo4j, { Driver, Session } from 'neo4j-driver'

let driver: Driver | null = null
let driverUri: string | null = null

function getNeo4jUri(): string {
  return process.env.NEO4J_URI || 'bolt://localhost:7687'
}

function isSafeClearTarget(uri: string): boolean {
  return /^(bolt|neo4j):\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(uri)
}

export function getDriver(): Driver {
  if (!driver) {
    driverUri = getNeo4jUri()
    driver = neo4j.driver(
      driverUri,
      neo4j.auth.basic(
        process.env.NEO4J_USER || 'neo4j',
        process.env.NEO4J_PASSWORD || 'password'
      )
    )
  }
  return driver
}

export async function closeNeo4j(): Promise<void> {
  if (driver) {
    await driver.close()
    driver = null
    driverUri = null
  }
}

export async function clearGraph(): Promise<void> {
  if (process.env.NEO4J_ALLOW_CLEAR !== '1') {
    throw new Error('Graph clear işlemi için NEO4J_ALLOW_CLEAR=1 gerekli.')
  }

  const uri = getNeo4jUri()
  if (!isSafeClearTarget(uri)) {
    throw new Error(`Graph clear yalnızca lokal Neo4j hedeflerinde izinli: ${uri}`)
  }
  if (driverUri && driverUri !== uri) {
    throw new Error(`Aktif Neo4j bağlantısı (${driverUri}) ile clear hedefi (${uri}) uyuşmuyor.`)
  }

  const session = getDriver().session()
  try {
    await session.run('MATCH (n) DETACH DELETE n')
  } finally {
    await session.close()
  }
}

/** MERGE bir node — varsa günceller, yoksa oluşturur */
export async function mergeNode(
  label: string,
  properties: Record<string, string>,
  confidenceScore?: number  // C_v skoru (0-1), verilirse node property olarak yazılır
): Promise<{ nodesCreated: number }> {
  const session = getDriver().session()
  try {
    const key = properties.value || properties.name || Object.values(properties)[0]
    const props = confidenceScore !== undefined
      ? { ...properties, confidence: confidenceScore }
      : properties
    const result = await session.run(
      `MERGE (n:${sanitizeLabel(label)} {value: $key})
       SET n += $props, n.updatedAt = datetime()`,
      { key, props }
    )
    // Bolt Optimization: Extract accurate node creation count directly from the query execution
    // summary. This eliminates the need for expensive O(N) graph-wide count() queries.
    return { nodesCreated: result.summary.counters.updates().nodesCreated }
  } finally {
    await session.close()
  }
}

/** Güven seviyesi — her ilişkiye atanır */
export type ConfidenceLevel = 'verified' | 'high' | 'medium' | 'low'

/** MERGE bir ilişki — iki node arasında edge oluşturur, kaynak ve güven seviyesi ile */
export async function mergeRelation(
  fromLabel: string,
  fromValue: string,
  toLabel: string,
  toValue: string,
  relationType: string,
  meta?: { source?: string; confidence?: ConfidenceLevel },
  confidenceScore?: number  // C_v sayısal skoru (0-1), verilirse ilişki property'si olarak eklenir
): Promise<{ nodesCreated: number; relsCreated: number }> {
  const session = getDriver().session()
  try {
    const hasScore = confidenceScore !== undefined
    const setClause = meta
      ? `, r.source = $source, r.confidence = $confidence${hasScore ? ', r.confidence_score = $confidenceScore' : ''}, r.updatedAt = datetime()`
      : `${hasScore ? ', r.confidence_score = $confidenceScore' : ''}, r.updatedAt = datetime()`
    const result = await session.run(
      `MERGE (a:${sanitizeLabel(fromLabel)} {value: $fromVal})
       MERGE (b:${sanitizeLabel(toLabel)} {value: $toVal})
       MERGE (a)-[r:${sanitizeLabel(relationType)}]->(b)
       SET r += {}${setClause}`,
      {
        fromVal: fromValue,
        toVal: toValue,
        source: meta?.source ?? 'unknown',
        confidence: meta?.confidence ?? 'medium',
        ...(hasScore ? { confidenceScore } : {}),
      }
    )
    // Bolt Optimization: Directly obtain accurate nodes/relationships created counts from
    // the driver's query result summary, eliminating O(N) graph-wide count() queries.
    const updates = result.summary.counters.updates()
    return {
      nodesCreated: updates.nodesCreated,
      relsCreated: updates.relationshipsCreated
    }
  } finally {
    await session.close()
  }
}

/** Bir node'un tüm bağlantılarını getir — kaynak ve güven seviyesi ile */
export async function getConnections(value: string): Promise<
  Array<{ from: string; relation: string; to: string; toLabel: string; source?: string; confidence?: string }>
> {
  const session = getDriver().session()
  try {
    const result = await session.run(
      `MATCH (a {value: $val})-[r]->(b)
       RETURN a.value AS from, type(r) AS relation, b.value AS to, labels(b)[0] AS toLabel,
              r.source AS source, r.confidence AS confidence
       UNION
       MATCH (a)-[r]->(b {value: $val})
       RETURN a.value AS from, type(r) AS relation, b.value AS to, labels(b)[0] AS toLabel,
              r.source AS source, r.confidence AS confidence
       UNION
       MATCH (a {value: $val})-[:HAS_PROFILE]->(:Profile)-[:ON_PLATFORM]->(platform:Platform)
       RETURN a.value AS from, 'HAS_PROFILE_ON' AS relation, platform.value AS to, labels(platform)[0] AS toLabel,
              null AS source, null AS confidence`,
      { val: value }
    )
    return result.records.map((r) => ({
      from: r.get('from') as string,
      relation: r.get('relation') as string,
      to: r.get('to') as string,
      toLabel: r.get('toLabel') as string,
      source: r.get('source') as string | undefined,
      confidence: r.get('confidence') as string | undefined,
    }))
  } finally {
    await session.close()
  }
}

/** Tüm graf istatistiklerini getir */
export async function getGraphStats(): Promise<{ nodes: number; relationships: number }> {
  const session = getDriver().session()
  try {
    const nodesResult = await session.run('MATCH (n) RETURN count(n) AS c')
    const relsResult = await session.run('MATCH ()-[r]->() RETURN count(r) AS c')
    return {
      nodes: (nodesResult.records[0]?.get('c') as any)?.toNumber?.() ?? 0,
      relationships: (relsResult.records[0]?.get('c') as any)?.toNumber?.() ?? 0,
    }
  } finally {
    await session.close()
  }
}

export async function getGraphNodeCountsByLabel(): Promise<Array<{ label: string; count: number }>> {
  const session = getDriver().session()
  try {
    const result = await session.run(
      'MATCH (n) RETURN labels(n)[0] AS label, count(n) AS c ORDER BY label'
    )
    return result.records.map((record) => ({
      label: record.get('label') as string,
      count: (record.get('c') as any)?.toNumber?.() ?? Number(record.get('c')),
    }))
  } finally {
    await session.close()
  }
}

export async function listGraphNodes(
  limit = 100,
  label?: string
): Promise<Array<{ label: string; value: string }>> {
  const session = getDriver().session()
  try {
    const safeLimit = Math.min(Math.max(limit, 1), 200)
    if (label) {
      const sanitized = sanitizeLabel(label)
      const result = await session.run(
        `MATCH (n:${sanitized}) RETURN labels(n)[0] AS label, n.value AS value ORDER BY value LIMIT toInteger($limit)`,
        { limit: safeLimit }
      )
      return result.records.map((record) => ({
        label: record.get('label') as string,
        value: record.get('value') as string,
      }))
    }

    const result = await session.run(
      'MATCH (n) RETURN labels(n)[0] AS label, n.value AS value ORDER BY label, value LIMIT toInteger($limit)',
      { limit: safeLimit }
    )
    return result.records.map((record) => ({
      label: record.get('label') as string,
      value: record.get('value') as string,
    }))
  } finally {
    await session.close()
  }
}

export async function pruneMisclassifiedFullNameUsernames(): Promise<{
  usernamesRemoved: number
  profilesRemoved: number
  orphanPlatformsRemoved: number
}> {
  const session = getDriver().session()
  try {
    const result = await session.run(`
      MATCH (u:Username)
      WHERE u.value CONTAINS ' '
        AND EXISTS { MATCH (:Person {value: u.value}) }
      OPTIONAL MATCH (u)-[:HAS_PROFILE]->(profile:Profile)
      WITH collect(DISTINCT u) AS usernames, collect(DISTINCT profile) AS profiles
      CALL {
        WITH profiles
        UNWIND profiles AS profile
        WITH profile WHERE profile IS NOT NULL
        DETACH DELETE profile
        RETURN count(profile) AS profilesRemoved
      }
      CALL {
        WITH usernames
        UNWIND usernames AS username
        WITH username WHERE username IS NOT NULL
        DETACH DELETE username
        RETURN count(username) AS usernamesRemoved
      }
      CALL {
        MATCH (platform:Platform)
        WHERE NOT EXISTS { MATCH (:Profile)-[:ON_PLATFORM]->(platform) }
        DETACH DELETE platform
        RETURN count(platform) AS orphanPlatformsRemoved
      }
      RETURN usernamesRemoved, profilesRemoved, orphanPlatformsRemoved
    `)

    return {
      usernamesRemoved: (result.records[0]?.get('usernamesRemoved') as any)?.toNumber?.() ?? 0,
      profilesRemoved: (result.records[0]?.get('profilesRemoved') as any)?.toNumber?.() ?? 0,
      orphanPlatformsRemoved: (result.records[0]?.get('orphanPlatformsRemoved') as any)?.toNumber?.() ?? 0,
    }
  } finally {
    await session.close()
  }
}

/** Bir username'e bağlı tüm doğrulanmış tanımlayıcıları getir (çapraz doğrulama için) */
export async function findLinkedIdentifiers(username: string): Promise<{
  emails: string[]
  realNames: string[]
  handles: string[]
  websites: string[]
  avatarUrl?: string
}> {
  const session = getDriver().session()
  try {
    const result = await session.run(
      `MATCH (u:Username {value: $username})
       OPTIONAL MATCH (u)-[:USES_EMAIL]->(e:Email)
       OPTIONAL MATCH (u)-[:REAL_NAME]->(p:Person)
       OPTIONAL MATCH (u)-[:TWITTER_ACCOUNT]->(t:Username)
       OPTIONAL MATCH (u)-[:OWNS_WEBSITE]->(w:Website)
       RETURN u.avatarUrl AS avatarUrl,
              collect(DISTINCT e.value) AS emails,
              collect(DISTINCT p.value) AS realNames,
              collect(DISTINCT t.value) AS handles,
              collect(DISTINCT w.value) AS websites`,
      { username }
    )
    const record = result.records[0]
    return {
      emails: (record?.get('emails') ?? []).filter(Boolean) as string[],
      realNames: (record?.get('realNames') ?? []).filter(Boolean) as string[],
      handles: (record?.get('handles') ?? []).filter(Boolean) as string[],
      websites: (record?.get('websites') ?? []).filter(Boolean) as string[],
      avatarUrl: record?.get('avatarUrl') as string | undefined,
    }
  } finally {
    await session.close()
  }
}

/** Label injection önleme — sadece alfanumerik */
function sanitizeLabel(label: string): string {
  return label.replace(/[^a-zA-Z0-9_]/g, '')
}

/** OSINT sonuçlarını grafa toplu yaz — kaynak ve güven seviyesi ile */
export async function writeOsintToGraph(
  seedUsername: string,
  data: {
    emails?: string[]
    platforms?: Array<{ platform: string; url: string }>
    realName?: string
    location?: string
    company?: string
    twitter?: string
    blog?: string
    avatarUrl?: string
  },
  source: string = 'unknown'
): Promise<{ nodesCreated: number; relsCreated: number }> {
  let nodesCreated = 0
  let relsCreated = 0

  // Confidence: kaynak-bazlı otomatik atama
  const confidence = sourceToConfidence(source)
  const meta = { source, confidence }

  // Seed node
  const usernameProps: Record<string, string> = { value: seedUsername }
  if (data.avatarUrl) {
    usernameProps.avatarUrl = data.avatarUrl
  }
  const n1 = await mergeNode('Username', usernameProps)
  nodesCreated += n1.nodesCreated

  // Emails
  for (const email of data.emails || []) {
    const n2 = await mergeNode('Email', { value: email })
    nodesCreated += n2.nodesCreated
    const r1 = await mergeRelation('Username', seedUsername, 'Email', email, 'USES_EMAIL', meta)
    nodesCreated += r1.nodesCreated
    relsCreated += r1.relsCreated
  }

  // Platforms
  for (const p of data.platforms || []) {
    const n3 = await mergeNode('Platform', { value: p.platform })
    nodesCreated += n3.nodesCreated
    const n4 = await mergeNode('Profile', { value: p.url, platform: p.platform })
    nodesCreated += n4.nodesCreated
    const r2 = await mergeRelation('Username', seedUsername, 'Profile', p.url, 'HAS_PROFILE', meta)
    nodesCreated += r2.nodesCreated
    relsCreated += r2.relsCreated
    const r3 = await mergeRelation('Profile', p.url, 'Platform', p.platform, 'ON_PLATFORM', meta)
    nodesCreated += r3.nodesCreated
    relsCreated += r3.relsCreated
  }

  // Real name
  if (data.realName) {
    const n5 = await mergeNode('Person', { value: data.realName })
    nodesCreated += n5.nodesCreated
    const r4 = await mergeRelation('Username', seedUsername, 'Person', data.realName, 'REAL_NAME', meta)
    nodesCreated += r4.nodesCreated
    relsCreated += r4.relsCreated
  }

  // Location
  if (data.location) {
    const n6 = await mergeNode('Location', { value: data.location })
    nodesCreated += n6.nodesCreated
    const r5 = await mergeRelation('Username', seedUsername, 'Location', data.location, 'LOCATED_IN', meta)
    nodesCreated += r5.nodesCreated
    relsCreated += r5.relsCreated
  }

  // Company
  if (data.company) {
    const n7 = await mergeNode('Organization', { value: data.company })
    nodesCreated += n7.nodesCreated
    const r6 = await mergeRelation('Username', seedUsername, 'Organization', data.company, 'WORKS_AT', meta)
    nodesCreated += r6.nodesCreated
    relsCreated += r6.relsCreated
  }

  // Twitter
  if (data.twitter) {
    const n8 = await mergeNode('Username', { value: data.twitter })
    nodesCreated += n8.nodesCreated
    const r7 = await mergeRelation('Username', seedUsername, 'Username', data.twitter, 'TWITTER_ACCOUNT', meta)
    nodesCreated += r7.nodesCreated
    relsCreated += r7.relsCreated
  }

  // Blog
  if (data.blog) {
    const n9 = await mergeNode('Website', { value: data.blog })
    nodesCreated += n9.nodesCreated
    const r8 = await mergeRelation('Username', seedUsername, 'Website', data.blog, 'OWNS_WEBSITE', meta)
    nodesCreated += r8.nodesCreated
    relsCreated += r8.relsCreated
  }

  return {
    nodesCreated,
    relsCreated,
  }
}

/** Kaynak adından otomatik güven seviyesi çıkar */
function sourceToConfidence(source: string): ConfidenceLevel {
  if (source === 'github_api' || source === 'gpg_key') return 'verified'
  if (source === 'commit_email') return 'high'
  if (source === 'holehe' || source === 'hibp') return 'high'
  if (source === 'sherlock') return 'medium' // Sherlock sadece HTTP 200 kontrol eder, kimlik doğrulamaz
  if (source === 'wayback' || source === 'metadata') return 'medium'
  return 'low'
}

/**
 * Email'in kayıtlı olduğu platformları grafa yaz.
 * Holehe sonuçlarıyla Email → REGISTERED_ON → Platform ilişkisi kurar.
 */
export async function writeEmailRegistrations(
  email: string,
  services: Array<{ name: string; emailrecovery?: string | null; phoneNumber?: string | null }>,
  source: string = 'holehe'
): Promise<{ nodesCreated: number; relsCreated: number }> {
  let nodesCreated = 0
  let relsCreated = 0
  const confidence = sourceToConfidence(source)
  const meta = { source, confidence }

  const n1 = await mergeNode('Email', { value: email })
  nodesCreated += n1.nodesCreated

  for (const s of services) {
    const n2 = await mergeNode('Platform', { value: s.name })
    nodesCreated += n2.nodesCreated
    const r1 = await mergeRelation('Email', email, 'Platform', s.name, 'REGISTERED_ON', meta)
    nodesCreated += r1.nodesCreated
    relsCreated += r1.relsCreated

    // Recovery email veya telefon varsa ekstra node oluştur
    if (s.emailrecovery && s.emailrecovery !== 'null') {
      const n3 = await mergeNode('Email', { value: s.emailrecovery })
      nodesCreated += n3.nodesCreated
      const r2 = await mergeRelation('Email', email, 'Email', s.emailrecovery, 'RECOVERY_EMAIL', meta)
      nodesCreated += r2.nodesCreated
      relsCreated += r2.relsCreated
    }
    if (s.phoneNumber && s.phoneNumber !== 'null') {
      const n4 = await mergeNode('Phone', { value: s.phoneNumber })
      nodesCreated += n4.nodesCreated
      const r3 = await mergeRelation('Email', email, 'Phone', s.phoneNumber, 'LINKED_PHONE', meta)
      nodesCreated += r3.nodesCreated
      relsCreated += r3.relsCreated
    }
  }

  return { nodesCreated, relsCreated }
}

/**
 * Email'in bulunduğu veri sızıntılarını grafa yaz.
 * Email → LEAKED_IN → Breach ilişkisi kurar.
 */
export async function writeBreachData(
  email: string,
  breaches: Array<{ name: string; domain: string; breachDate: string; dataClasses: string[] }>,
  source: string = 'hibp'
): Promise<{ nodesCreated: number; relsCreated: number }> {
  let nodesCreated = 0
  let relsCreated = 0
  const confidence = sourceToConfidence(source)
  const meta = { source, confidence }

  const n1 = await mergeNode('Email', { value: email })
  nodesCreated += n1.nodesCreated

  for (const b of breaches) {
    const n2 = await mergeNode('Breach', { value: b.name, domain: b.domain, breachDate: b.breachDate })
    nodesCreated += n2.nodesCreated
    const r1 = await mergeRelation('Email', email, 'Breach', b.name, 'LEAKED_IN', meta)
    nodesCreated += r1.nodesCreated
    relsCreated += r1.relsCreated

    // Sızıntıdaki veri türlerini property olarak ekle
    const session = getDriver().session()
    try {
      await session.run(
        `MATCH (b:Breach {value: $name})
         SET b.dataClasses = $dataClasses, b.domain = $domain, b.breachDate = $breachDate`,
        { name: b.name, dataClasses: b.dataClasses.join(', '), domain: b.domain, breachDate: b.breachDate }
      )
    } finally {
      await session.close()
    }
  }

  return { nodesCreated, relsCreated }
}

/**
 * GitHub following bağlantılarını grafa yazar.
 * Username→FOLLOWS→Username ve bio bilgilerini (konum, bio, blog) node property'si olarak saklar.
 * Düşük follower'lı (gerçek kişi olası) hesaplar OSINT_TARGET olarak işaretlenir.
 */
export async function writeFollowingConnections(
  username: string,
  following: Array<{ username: string; name: string | null; bio: string | null; blog: string | null; location: string | null; followers: number; skipped: boolean }>,
  source: string = 'github_api'
): Promise<{ nodesCreated: number; relsCreated: number }> {
  let nodesCreated = 0
  let relsCreated = 0
  const meta = { source, confidence: sourceToConfidence(source) }

  for (const f of following) {
    const props: Record<string, string> = { value: f.username }
    if (f.name) props.realName = f.name
    if (f.bio) props.bio = f.bio
    if (f.location) props.location = f.location
    if (f.blog) props.blog = f.blog
    props.followerCount = String(f.followers)
    props.osintPriority = f.skipped ? 'low' : 'high'

    const n1 = await mergeNode('Username', props)
    nodesCreated += n1.nodesCreated
    const r1 = await mergeRelation('Username', username, 'Username', f.username, 'FOLLOWS', meta)
    nodesCreated += r1.nodesCreated
    relsCreated += r1.relsCreated

    // Blog link varsa Website node'u olarak bağla
    if (f.blog && (f.blog.startsWith('http://') || f.blog.startsWith('https://'))) {
      const n2 = await mergeNode('Website', { value: f.blog })
      nodesCreated += n2.nodesCreated
      const r2 = await mergeRelation('Username', f.username, 'Website', f.blog, 'OWNS_WEBSITE', meta)
      nodesCreated += r2.nodesCreated
      relsCreated += r2.relsCreated
    }
  }

  return { nodesCreated, relsCreated }
}

/**
 * Firecrawl scrape sonuçlarını grafa yazar.
 * Profile→SCRAPE_FOUND→Email/CryptoWallet/Username ilişkileri oluşturur.
 */
export async function writeScrapeData(
  profileUrl: string,
  data: {
    emails: string[]
    cryptoWallets: string[]
    usernameHints: string[]
  },
  source: string = 'firecrawl'
): Promise<{ nodesCreated: number; relsCreated: number }> {
  let nodesCreated = 0
  let relsCreated = 0
  const meta = { source, confidence: sourceToConfidence(source) }

  const n1 = await mergeNode('Website', { value: profileUrl })
  nodesCreated += n1.nodesCreated

  for (const email of data.emails) {
    const n2 = await mergeNode('Email', { value: email })
    nodesCreated += n2.nodesCreated
    const r1 = await mergeRelation('Website', profileUrl, 'Email', email, 'SCRAPE_FOUND', meta)
    nodesCreated += r1.nodesCreated
    relsCreated += r1.relsCreated
  }
  for (const wallet of data.cryptoWallets) {
    const n3 = await mergeNode('CryptoWallet', { value: wallet })
    nodesCreated += n3.nodesCreated
    const r2 = await mergeRelation('Website', profileUrl, 'CryptoWallet', wallet, 'SCRAPE_FOUND', meta)
    nodesCreated += r2.nodesCreated
    relsCreated += r2.relsCreated
  }
  for (const hint of data.usernameHints) {
    const n4 = await mergeNode('Username', { value: hint })
    nodesCreated += n4.nodesCreated
    const r3 = await mergeRelation('Website', profileUrl, 'Username', hint, 'SCRAPE_FOUND', meta)
    nodesCreated += r3.nodesCreated
    relsCreated += r3.relsCreated
  }

  return { nodesCreated, relsCreated }
}

/**
 * SAME_AS ilişkisi kur — iki farklı platformdaki hesabın aynı kişiye ait olduğuna dair kanıt.
 * Pivot noktası: email eşleşmesi, SSH key eşleşmesi vb.
 */
export async function mergeSameAsRelation(
  fromLabel: string,
  fromValue: string,
  toLabel: string,
  toValue: string,
  evidence: string,
  source: string
): Promise<void> {
  const confidence = sourceToConfidence(source)
  const session = getDriver().session()
  try {
    await session.run(
      `MERGE (a:${sanitizeLabel(fromLabel)} {value: $fromVal})
       MERGE (b:${sanitizeLabel(toLabel)} {value: $toVal})
       MERGE (a)-[r:SAME_AS]->(b)
       SET r.evidence = $evidence, r.source = $source, r.confidence = $confidence, r.updatedAt = datetime()`,
      { fromVal: fromValue, toVal: toValue, evidence, source, confidence }
    )
  } finally {
    await session.close()
  }
}

/** Tüm graf verisini D3.js uyumlu JSON formatına dışa aktar */
export interface GraphNode {
  id: string
  label: string
  properties: Record<string, string>
}

export interface GraphEdge {
  source: string
  target: string
  type: string
  confidence?: string
  source_tool?: string
}

/** Grafta Person node'larını isimle ters ara — bağlı Username/Email bilgilerini döndür */
export async function findPersonByName(name: string): Promise<Array<{
  personName: string
  linkedUsernames: string[]
  linkedEmails: string[]
  linkedLocations: string[]
  linkedOrganizations: string[]
}>> {
  const session = getDriver().session()
  try {
    const result = await session.run(
      `MATCH (p:Person)
       WHERE toLower(p.value) CONTAINS toLower($name)
       OPTIONAL MATCH (u:Username)-[:REAL_NAME]->(p)
       OPTIONAL MATCH (u)-[:USES_EMAIL]->(e:Email)
       OPTIONAL MATCH (u)-[:LOCATED_IN]->(loc:Location)
       OPTIONAL MATCH (u)-[:WORKS_AT]->(org:Organization)
       RETURN p.value AS personName,
              collect(DISTINCT u.value) AS linkedUsernames,
              collect(DISTINCT e.value) AS linkedEmails,
              collect(DISTINCT loc.value) AS linkedLocations,
              collect(DISTINCT org.value) AS linkedOrganizations`,
      { name }
    )
    return result.records.map(r => ({
      personName: r.get('personName') as string,
      linkedUsernames: (r.get('linkedUsernames') ?? []).filter(Boolean) as string[],
      linkedEmails: (r.get('linkedEmails') ?? []).filter(Boolean) as string[],
      linkedLocations: (r.get('linkedLocations') ?? []).filter(Boolean) as string[],
      linkedOrganizations: (r.get('linkedOrganizations') ?? []).filter(Boolean) as string[],
    }))
  } finally {
    await session.close()
  }
}

export async function exportGraphForVisualization(): Promise<{
  nodes: GraphNode[]
  edges: GraphEdge[]
}> {
  const session = getDriver().session()
  try {
    // Tüm node'ları çek — elementId'yi her zaman sakla
    const nodesResult = await session.run(
      `MATCH (n) RETURN labels(n)[0] AS label, properties(n) AS props, elementId(n) AS eid`
    )
    const nodeMap = new Map<string, GraphNode>()
    const eidToId = new Map<string, string>()  // elementId → görsel ID eşlemesi
    for (const record of nodesResult.records) {
      const props = record.get('props') as Record<string, unknown>
      const eid = record.get('eid') as string
      const label = record.get('label') as string
      // value yoksa id, text, name sırasıyla dene; hiçbiri yoksa elementId kullan
      const value = String(props.value ?? props.id ?? props.name ?? props.text ?? '').slice(0, 80)
      const id = value || eid
      const cleanProps: Record<string, string> = {}
      for (const [k, v] of Object.entries(props)) {
        if (v != null) cleanProps[k] = String(v).slice(0, 500)
      }
      nodeMap.set(id, { id, label, properties: cleanProps })
      eidToId.set(eid, id)
    }

    // Tüm edge'leri çek — elementId tabanlı, value bağımsız
    const edgesResult = await session.run(
      `MATCH (a)-[r]->(b)
       RETURN elementId(a) AS fromEid, elementId(b) AS toEid,
              type(r) AS relType, r.confidence AS confidence, r.source AS sourceTool`
    )
    const edges: GraphEdge[] = edgesResult.records
      .map((r) => {
        const src = eidToId.get(r.get('fromEid') as string)
        const tgt = eidToId.get(r.get('toEid') as string)
        if (!src || !tgt) return null
        return {
          source: src,
          target: tgt,
          type: r.get('relType') as string,
          confidence: (r.get('confidence') as string) ?? undefined,
          source_tool: (r.get('sourceTool') as string) ?? undefined,
        } as GraphEdge
      })
      .filter((e): e is GraphEdge => e !== null)

    return { nodes: Array.from(nodeMap.values()), edges }
  } finally {
    await session.close()
  }
}

// ─── Cybersecurity Node Tipleri ─────────────────────────────────────────────

/**
 * LLM'in araştırma sırasında keşfettiği önemli bir OSINT bulgusunu grafa yazar.
 * Supervisor bu fonksiyonu "save_finding" aracı aracılığıyla çağırır.
 *
 * Desteklenen finding tipleri:
 *   identity   → Username/Email/Person/Website bağlantısı
 *   location   → Konum bilgisi
 *   affiliation → Kurum/örgüt bağlantısı
 *   alias      → Takma isim / alternatif username
 */
export async function writeFinding(
  subjectLabel: string,
  subjectValue: string,
  finding: {
    type: 'identity' | 'location' | 'affiliation' | 'alias' | 'association'
    targetLabel: string
    targetValue: string
    relation: string
    confidence?: ConfidenceLevel
    confidenceScore?: number  // C_v sayısal skoru (0-1)
    evidence?: string
    source?: string
  }
): Promise<{ nodesCreated: number; relsCreated: number }> {
  let nodesCreated = 0
  let relsCreated = 0
  const meta = {
    source: finding.source ?? 'supervisor_llm',
    confidence: finding.confidence ?? 'medium',
  }
  if (finding.evidence) {
    (meta as any).evidence = finding.evidence
  }

  const n1 = await mergeNode(subjectLabel, { value: subjectValue }, finding.confidenceScore)
  nodesCreated += n1.nodesCreated
  const n2 = await mergeNode(finding.targetLabel, { value: finding.targetValue })
  nodesCreated += n2.nodesCreated
  const r1 = await mergeRelation(
    subjectLabel, subjectValue,
    finding.targetLabel, finding.targetValue,
    sanitizeRelType(finding.relation),
    meta,
    finding.confidenceScore
  )
  nodesCreated += r1.nodesCreated
  relsCreated += r1.relsCreated

  return { nodesCreated, relsCreated }
}

/**
 * Siber güvenlik bulgusu — IOC, ThreatActor, C2Server, Malware, Campaign vb.
 * Supervisor'ın "save_ioc" aracı bu fonksiyonu çağırır.
 *
 * nodeType örnekleri: ThreatActor, C2Server, Malware, Campaign, IOC, PhishingDomain
 */
export async function writeCybersecurityNode(
  nodeType: string,
  value: string,
  properties: Record<string, string>,
  linkedTo?: {
    label: string
    value: string
    relation: string
  },
  source?: string
): Promise<{ nodesCreated: number; relsCreated: number }> {
  let nodesCreated = 0
  let relsCreated = 0
  const meta = { source: source ?? 'supervisor_llm', confidence: 'medium' as ConfidenceLevel }

  const allProps = { value, ...properties }
  const n1 = await mergeNode(nodeType, allProps)
  nodesCreated += n1.nodesCreated

  if (linkedTo) {
    const n2 = await mergeNode(linkedTo.label, { value: linkedTo.value })
    nodesCreated += n2.nodesCreated
    const r1 = await mergeRelation(
      nodeType, value,
      linkedTo.label, linkedTo.value,
      sanitizeRelType(linkedTo.relation),
      meta
    )
    nodesCreated += r1.nodesCreated
    relsCreated += r1.relsCreated
  }

  return { nodesCreated, relsCreated }
}

/**
 * Grafta zaten var olan iki node'u ilişkilendirir.
 * Supervisor'ın "link_entities" aracı bu fonksiyonu çağırır.
 */
export async function linkEntities(
  fromLabel: string,
  fromValue: string,
  toLabel: string,
  toValue: string,
  relation: string,
  options?: {
    evidence?: string
    confidence?: ConfidenceLevel
    source?: string
  }
): Promise<{ nodesCreated: number; relsCreated: number }> {
  let nodesCreated = 0
  let relsCreated = 0
  const meta: Record<string, string> = {
    source: options?.source ?? 'supervisor_llm',
    confidence: options?.confidence ?? 'medium',
  }
  if (options?.evidence) meta.evidence = options.evidence

  const n1 = await mergeNode(fromLabel, { value: fromValue })
  nodesCreated += n1.nodesCreated
  const n2 = await mergeNode(toLabel, { value: toValue })
  nodesCreated += n2.nodesCreated
  const r1 = await mergeRelation(fromLabel, fromValue, toLabel, toValue, sanitizeRelType(relation), meta)
  nodesCreated += r1.nodesCreated
  relsCreated += r1.relsCreated

  return { nodesCreated, relsCreated }
}

/**
 * Birden fazla bulguyu tek Neo4j session'ında toplu yazar.
 * Her finding için: subject node MERGE → target node MERGE → relation MERGE.
 * Tek tek save_finding çağrılarına kıyasla 10+ bulguda ~80% daha az session açma.
 */
export async function batchWriteFindings(
  findings: Array<{
    subjectLabel: string
    subjectValue: string
    targetLabel: string
    targetValue: string
    relation: string
    confidence?: ConfidenceLevel
    confidenceScore?: number  // C_v sayısal skoru (0-1)
    evidence?: string
  }>
): Promise<{ nodesCreated: number; relsCreated: number; errors: string[] }> {
  if (findings.length === 0) return { nodesCreated: 0, relsCreated: 0, errors: [] }
  if (findings.length > 30) {
    return { nodesCreated: 0, relsCreated: 0, errors: [`Maksimum 30 bulgu gönderilebilir, gelen: ${findings.length}`] }
  }

  let nodesCreated = 0
  let relsCreated = 0
  const errors: string[] = []
  const session = getDriver().session()

  try {
    for (const f of findings) {
      try {
        const sLabel = sanitizeLabel(f.subjectLabel)
        const tLabel = sanitizeLabel(f.targetLabel)
        const relType = sanitizeLabel(sanitizeRelType(f.relation))
        const meta: Record<string, unknown> = {
          source: 'supervisor_llm',
          confidence: f.confidence ?? 'medium',
        }
        if (f.evidence) meta.evidence = f.evidence
        if (f.confidenceScore !== undefined) meta.confidence_score = f.confidenceScore

        const nodeProps: Record<string, unknown> = { value: f.subjectValue, updatedAt: 'datetime()' }
        const nodePropsBTarget: Record<string, unknown> = { value: f.targetValue, updatedAt: 'datetime()' }
        if (f.confidenceScore !== undefined) nodeProps.confidence = f.confidenceScore

        const result = await session.run(
          `MERGE (a:${sLabel} {value: $sVal})
           SET a += $aProps
           MERGE (b:${tLabel} {value: $tVal})
           SET b += {value: $tVal, updatedAt: datetime()}
           MERGE (a)-[r:${relType}]->(b)
           SET r += $meta`,
          { sVal: f.subjectValue, tVal: f.targetValue, aProps: nodeProps, meta }
        )
        // Bolt Optimization: Retrieve precise node/relationship creation counts from the
        // query result summary rather than doing a global O(N) getGraphStats() before and after.
        const updates = result.summary.counters.updates()
        nodesCreated += updates.nodesCreated
        relsCreated += updates.relationshipsCreated
      } catch (e) {
        errors.push(`${f.subjectLabel}:${f.subjectValue} → ${f.targetLabel}:${f.targetValue}: ${(e as Error).message}`)
      }
    }
  } finally {
    await session.close()
  }

  return { nodesCreated, relsCreated, errors }
}

/** İlişki adını güvenli hale getirir — boşluk → _, özel char kaldır */
function sanitizeRelType(rel: string): string {
  return rel.toUpperCase().replace(/\s+/g, '_').replace(/[^A-Z0-9_]/g, '')
}

/**
 * GNN eğitimi için node'u silmek yerine soft-label olarak işaretler.
 * mlLabel: 'false_positive' → negatif eğitim örneği olarak korunur.
 * mlLabel: 'verified'      → pozitif eğitim örneği.
 * mlLabel: 'uncertain'     → eğitim setinden dışla.
 *
 * NOT: deleteGraphNodeAndRelations'ın yerini almaz — insan doğrulaması için kullanılır.
 */
export async function markNodeMlLabel(
  label: string,
  value: string,
  mlLabel: 'false_positive' | 'verified' | 'uncertain',
  reason?: string
): Promise<boolean> {
  const session = getDriver().session()
  const safeLabel = sanitizeLabel(label)
  try {
    const result = await session.run(
      `MATCH (n:${safeLabel} {value: $value})
       SET n.mlLabel = $mlLabel,
           n.mlLabeledBy = 'human',
           n.mlLabeledAt = timestamp()
           ${reason ? ', n.mlLabelReason = $reason' : ''}
       RETURN count(n) as updated`,
      { value, mlLabel, ...(reason ? { reason } : {}) }
    )
    const updated = result.records[0]?.get('updated').toNumber() ?? 0
    return updated > 0
  } finally {
    await session.close()
  }
}

export async function deleteGraphNodeAndRelations(label: string, value: string): Promise<boolean> {
  const session = getDriver().session()
  const safeLabel = sanitizeLabel(label)

  try {
    const result = await session.run(
      `MATCH (n:${safeLabel} {value: $value}) DETACH DELETE n RETURN count(n) as deleted`,
      { value }
    )
    
    // Check if any node was deleted (count > 0)
    const deletedCount = result.records[0]?.get('deleted')?.toNumber() || 0
    return deletedCount > 0
  } catch (error: any) {
    console.error(`[Neo4j] Düğüm silme hatası (${label}:${value}):`, error.message)
    return false
  } finally {
    await session.close()
  }
}
