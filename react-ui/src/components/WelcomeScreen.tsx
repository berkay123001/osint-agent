interface Preset {
  icon: string;
  title: string;
  desc: string;
  query: string;
}

const PRESETS: Preset[] = [
  {
    icon: 'person_search',
    title: 'Kimlik OSINT',
    desc: 'Kullanıcı adı, e-posta veya GitHub profili araştır',
    query: 'Investigate the GitHub user defunkt — usernames, emails, linked accounts',
  },
  {
    icon: 'fact_check',
    title: 'Fact-check',
    desc: 'Haber veya iddiayı kaynaklarla doğrula',
    query: 'Fact-check recent claims about major tech layoffs with credible sources',
  },
  {
    icon: 'menu_book',
    title: 'Akademik',
    desc: 'Makale, atıf ağı ve araştırmacı profili',
    query: 'Analyze the impact and citation network of the Attention is All You Need paper',
  },
  {
    icon: 'image_search',
    title: 'Görsel İstihbarat',
    desc: 'Tersine görsel arama, EXIF ve pHash',
    query: 'How do I reverse-image search and extract EXIF metadata from a photo URL?',
  },
];

interface Props {
  onSelect: (query: string) => void;
  disabled?: boolean;
}

export function WelcomeScreen({ onSelect, disabled }: Props) {
  return (
    <div className="welcome">
      <div className="welcome-orb">
        <span className="material-symbols-outlined">travel_explore</span>
      </div>
      <h1>Araştırmaya başla</h1>
      <p>
        Kişi, kullanıcı adı, e-posta, haber doğrulama veya akademik sorgu girin.
        Çok ajanlı sistem otomatik yönlendirir.
      </p>
      <div className="chip-grid">
        {PRESETS.map((p) => (
          <button
            key={p.title}
            type="button"
            className="preset-chip"
            disabled={disabled}
            onClick={() => onSelect(p.query)}
          >
            <div className="preset-icon">
              <span className="material-symbols-outlined">{p.icon}</span>
            </div>
            <div className="preset-body">
              <div className="preset-title">{p.title}</div>
              <div className="preset-desc">{p.desc}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
