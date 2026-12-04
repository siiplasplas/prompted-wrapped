# Prompted

**Claude Code ve Codex ile geçen yılın, Wrapped tarzı bir hikaye olarak.** Tamamen kendi bilgisayarında çalışır, bağımlılığı yoktur.

![Prompted önizleme](docs/preview.png)

```bash
npx prompted-wrapped
```

Bilgisayarındaki kayıtları okur, `prompted-<yıl>.html` dosyasını yazar ve tarayıcıda açar. Hikayeyi müzikle izle, sonunda özet kartını (1080×1920) indirip paylaş.

## Neler var

- Yılın ilk prompt'u ve toplam prompt sayın (önce tahmin et)
- Zirve saatin (onu da tahmin et), en uzun serin, en çılgın günün ve haftanın favori günü
- Toplam token ve liste fiyatlarıyla tahmini API maliyeti (cache okuma ve yazma ayrı fiyatlanır)
- En çok çalıştığın repolar, Claude model karışımın, Codex'le kaç gün "aldattığın"
- Prompt alışkanlıkların: kaç kez *lütfen*, *hâlâ çalışmıyor* dedin, kaç kez *you're absolutely right* duydun
- Birlikte yazdığınız kod satırları (AI imzalı git commitlerinden)
- Coder tipin: Gece Yarısı Mimarı, Prompt Romancısı, İki Dünya Diplomatı ve fazlası
- X, LinkedIn, WhatsApp ya da telefonun paylaş menüsüne tek dokunuşla gönderilen, 1080×1920 kaydedilebilen özet posteri

Verisi olmayan slaytlar atlanır. Sadece history dosyan olsa bile temiz bir hikaye çıkar.

## 30 günlük silmeye rağmen tüm yıl

Claude Code transcriptleri varsayılan olarak 30 gün sonra siler. Prompted yılı şu kaynakları birleştirerek kurar:

| Kaynak | Ne veriyor |
|---|---|
| `~/.claude/history.jsonl` | Yazdığın her prompt: zaman, proje, metin |
| `~/.claude/projects/**/*.jsonl` | Son haftaların ayrıntısı: token, model, araç kullanımı |
| `~/.claude/stats-cache.json` | `/stats` günlük token toplamları (transcriptler silinse de kalır) |
| `~/.claude.json` | Claude Code'u ilk açtığın tarih |
| `~/.codex/sessions`, `~/.codex/history.jsonl` | Codex oturumları, prompt'lar, token |
| git geçmişi | Claude veya Codex imzalı commitlerin ve satır sayıları |

Aynı prompt birden fazla kaynakta görünürse bir kez sayılır. Günlük token'da hangi kaynak daha fazlasını gösteriyorsa o alınır.

Gelecek yılın özeti eksiksiz olsun diye:

```bash
npx prompted-wrapped --keep-history
```

Bu, `~/.claude/settings.json` içindeki `cleanupPeriodDays` değerini 3650 yapar (önce yanına yedek alır).

## Gizlilik

- İnternete hiçbir şey gönderilmez. Tek istisna `--github`: PR'larını kendi `gh` oturumunla sayar.
- HTML dosyası yılın ilk prompt'unun metnini içerir. Anahtar, token, şifre ve e-postaya benzeyen her şey maskelenir. Hiç göstermemek için `--hide-first`.
- `--doctor` hangi kaynakların bulunduğunu sadece sayılarla gösterir.

## Seçenekler

`npx prompted-wrapped --help` tüm seçenekleri listeler: `--year`, `--out`, `--lang en|tr`, `--no-open`, `--no-git`, `--roots`, `--github`, `--hide-first`, `--json`, `--doctor`, `--keep-history`.

Node.js 18 veya üstü gerekir. macOS, Linux ve Windows'ta çalışır.

## Lisans

MIT. Anthropic, OpenAI veya Spotify ile bağlantısı yoktur.
