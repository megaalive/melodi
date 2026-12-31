# Membuat lagu dan tautan Melodi

[▶ Dengarkan Pagi Baru](https://megaalive.github.io/melodi/?song=C.E4:360.G4.C5.-,F.A4.C5.R.A4,G.B4.D5.C5.B4,C.C5&title=Pagi+Baru&bpm=96&transpose=2&bend=3:whole-release&vibrato=11:subtle) · [Contoh lengkap](../examples/expressive.txt) · [Rujukan singkat](../llms.txt)

Tekan **Play**. Di birama pertama, F♯4 berhenti sesaat sebelum A4. Nada D5 naik dua semiton lalu kembali. Di akhir lagu, D5 diberi vibrato lembut. Tiga kontrol yang menghasilkan bagian awal itu adalah `E4:360`, `transpose=2`, dan `bend=3:whole-release`.

## Pilih cara kerja

| Kebutuhan | Cara |
|---|---|
| Model hanya bisa menulis teks | Tulis URL dengan `?song=`, lalu tambahkan parameter dengan `&`. |
| Menulis beberapa bagian lagu | Pakai berkas teks. Satu parameter per baris, lalu satu birama per baris. |
| Menyimpan hasil generator secara persis | Pakai `--native` atau **Bagikan** agar hasil saat ini masuk ke `?m=`. |
| Lagu panjang, banyak trek perkusi, atau perlu mengedit proyek yang sudah ada | Pakai `--project` dan `--export` dengan berkas Studio. |
| Menguji jawaban agen | Pakai `--check` untuk membaca kembali URL, lalu tekan **Play** jika ingin menguji audio. |

Contoh tanpa shell, sekaligus contoh format sebuah jawaban agen.

[▶ Putar di Melodi](https://megaalive.github.io/melodi/?song=Am.A4.C5.E5.-,F.A4.G4.F4.R,E.Gs4.B4.E5.D5,Am.C5.A4.-.-&title=Langit+Sore&bpm=88&bend=3:half-release&vibrato=12:vocal&drums=soft)

Jangan salin contoh sebagai jawaban permintaan komposisi baru. Ikuti brief, pilih motif sendiri dan tentukan apa yang berubah ketika motif kembali. Untuk brief MUSIC.md, petakan instruksi *Keep* ke elemen yang tetap dan *Change* ke elemen yang berubah, misalnya ritme yang sama dengan akhir berbeda.

## 1. Waktu dan nada

Di URL, koma memisahkan birama dan titik memisahkan isi birama. Dalam berkas teks gunakan baris baru dan spasi sebagai gantinya. Di URL gunakan `+` untuk spasi, `%26` untuk &, `%2B` untuk + dan `s` untuk kres. Jangan masukkan # mentah karena browser akan memotong kueri. Dalam berkas teks tulis judul dan lirik apa adanya.

- Awali birama dengan akor atau `N` untuk tanpa akor. Tulis 1–16 slot yang membagi panjang birama menjadi tick bulat. `R` memberi jeda, `-` memperpanjang nada yang berakhir tepat di awal slot itu, termasuk lintas birama.
- `C4` adalah MIDI 60. Gunakan `Fs4` atau `Bb4`. Rentang MIDI 0–127. Tulis oktaf pada nada, tanpa oktaf pada akor.
- Satu not seperempat = 480 tick. Seperenam belas = 120, seperdelapan = 240, seperdelapan bertitik = 360, seperempat bertitik = 720. Panjang birama = 1920 × pembilang / penyebut. Durasi detik = tick × 60 / (480 × BPM). Jadi 24 birama 4/4 di 96 BPM berlangsung semenit bila semua birama terisi penuh.
- Setiap nada bersuara mendapatkan nomor **mulai dari 1 dalam urutan penulisan**, termasuk nada ber-volume nol. Akor, R dan - tidak dihitung. Nomor tetap mengikuti urutan penulisan walaupun onset digeser. Hitung tick mulai dari **0**.

| Penulisan | Efek |
|---|---|
| `C.E4:360.G4.C5.-` | E4 pada tick 0–360, G4 pada 480–960, C5 pada 960–1920. Batas akhir eksklusif. |
| `N.C4@0:480.E4@0:480.G4@540:120` | C4 dan E4 serentak. G4 masuk di tick 540 relatif terhadap awal birama. |
| `duration=1:360,3:840` | Timpa durasi akhir nada 1 dan 3 setelah tanda tahan diproses. Nada lain tetap di posisinya. |
| `title=Pagi+Baru&meter=7/8&bpm=87.5` | Default Melodi, 4/4, 96 BPM. BPM boleh pecahan 20–300. Pembilang 1–32, penyebut 1, 2, 4, 8, 16 atau 32. |
| `key=Dm` | Tetapkan tonalitas tertulis dan skala minor. Default mengikuti akar dan modus akor pertama, atau C jika diawali N. Tidak menggeser nada. |
| `scale=0,2,4,7,9&scaleName=Pentatonic` | Interval semiton relatif terhadap tonika, mulai 0 lalu naik sampai maksimal 11. Nama opsional. Nada yang ditulis tetap sama. |
| `shift=2:-12,5:7` | Geser nada 2 turun satu oktaf dan nada 5 naik tujuh semiton. |
| `transpose=-2` | Setelah shift, geser nada, akar akor dan tonika dua semiton ke bawah, termasuk materi terkunci. Nama tonika hasil memakai kres. Interval skala, kualitas akor, kurva, waktu dan drum tetap. Nada di luar MIDI ditolak. |

Pakai `nada@offset:durasi` untuk sinkop, staccato, legato dan nada tumpang tindih. Offset harus berada dalam birama. Durasi boleh melampaui akhir birama. Saat tidak ada angka, awal dan panjang nada mengikuti slot. Tanpa akor, jeda kosong di akhir tidak menambah durasi proyek. Untuk satu birama drum gunakan `song=N.R&drums=pop`.

## 2. Ekspresi

Cantumkan satu parameter per jenis. Ulangi pasangan nomor dan nilai di dalamnya dengan pemisah koma. Posisi pada kurva dihitung relatif terhadap panjang akhir nada.

| Parameter | Nilai dan satuan |
|---|---|
| `bend=3:whole-release,5:half` | Preset Piano Roll. half naik 1 semiton, whole naik 2. half-release dan whole-release kembali ke nada asli. |
| `bend=3:0/0:0.35/2:0.65/2:1/0` | 2–16 titik posisi/semiton. Posisi pertama 0, selanjutnya naik sampai maksimal 1. Rentang −12 sampai 12 semiton. Contoh mencapai +2 pada 35%, bertahan sampai 65% lalu turun. |
| `vibrato=3:subtle,5:5.8:0.25:0.3` | subtle, vocal, wide atau frekuensi Hz (0.5–12), kedalaman semiton (>0 sampai 2), tunda (0–1). Vibrato dapat bersamaan dengan bend. |
| `volume=1:0.8,3:0.95&pan=3:-0.25` | Volume 0–1, pan −1 kiri, 0 tengah, 1 kanan. Nilai default 1 dan 0 boleh dihilangkan saat berbagi. |
| `anchor=1,4&lock=3&generated=2` | Tandai jangkar, nada terkunci dan asal nada. generated hanya menetapkan asal. Gunakan gap untuk benar-benar mengisi ruang. |

## 3. Akor, pengiring dan perkusi

- Akor per birama mendukung mayor `C`, minor `Am`, diminished `Bdim` dan augmented `Caug`. Tambahkan kres atau mol pada akar. Akor tujuh, pilihan instrumen sintetis baru dan trek bas bebas tidak tersedia dalam pengiring Studio.
- Untuk pergantian di tengah birama gunakan `song=N.C4.D4.G4.-&chords=C:0:960:lock,G:960:960`. Semua birama harus diawali N. Format akor, tick awal absolut, durasi tick, dan `lock` opsional. Urutkan dari awal ke akhir tanpa tumpang tindih. Jeda antar-akor diperbolehkan.
- `harmony=arpeggio` atau `block`. `bass=root` atau `root-fifth`. Harmoni dan bas diturunkan dari akor. `mix=melody:0.95,harmony:0.8,bass:0.65,snare:0.6` menyimpan level 0–1. Gunakan 0 untuk membisukan kanal di tautan. Mute dan Solo di mixer hanya berlaku saat pemantauan.
- `drums=off` memberi kendali manual. `soft` menambah pola ringan. `pop` menggunakan preset Studio sepanjang birama tertulis dan melewati pukulan yang sudah ada pada alat dan waktu sama. Campurkan pola dan isian dengan `hits`.
- `hits=kick:0:100:accent,snare:480:75:ghost:120:-0.2:1` memakai urutan alat, tick absolut, velocity 1–127, artikulasi normal/ghost/accent, durasi tick, pan −1 sampai 1, tuning −12 sampai 12 semiton. Hanya dua kolom pertama yang wajib. Velocity default 80. Contoh tanpa durasi tetapi dengan pan adalah `ride:0:80:normal::-0.3`.
- Kit GM Standard menyediakan kick, snare, high-tom, mid-tom, low-tom, open-hi-hat, closed-hi-hat, ride dan crash. Kedua hi-hat saling memotong. Durasi hit turut menentukan batas waktu proyek. Hanya open-hi-hat yang menggunakan durasi untuk panjang bunyi dengan batas 0.32–1.1 detik. Alat lainnya mengikuti envelope tetap.

## 4. Lirik, struktur dan pengembangan

| Fitur | Cara |
|---|---|
| Teks dan suku kata | `lyrics=Pagi+baru&syllables=1:Pa,2-3:gi,4:ba,5:ru`. Teks mentah terpisah dari pemetaan. `2-3` memberi satu suku kata ke dua nada. `1.3` memilih nada tidak berurutan. `_:la` belum terhubung. |
| Pemetaan otomatis | `syllables=auto` membagi teks dengan heuristik Studio dan memetakan berdasarkan waktu. Periksa hasil, terutama bahasa campuran. Untuk onset bersamaan gunakan pemetaan eksplisit. Lirik tidak menghasilkan suara vokal. |
| Frasa dan bagian | `phrases=1-6,7-11&sections=1:Tanya,2:Jawab`. Frasa menunjuk nomor nada. Bagian menunjuk nomor frasa. Jangan gunakan koma di dalam nama bagian atau suku kata manual. |
| Mengisi celah | `song=C.C4.R.R.G4&anchor=1,2&phrases=1-2&gap=480:1440:42:1:smooth`. Awal dan akhir pada grid 120 tick, panjang maksimal 7680 tick. Dua jangkar membatasi celah kosong dalam satu frasa. Seed 0–4294967295, peringkat kandidat mulai 1, gaya balanced/smooth/leaping/repetitive. Peringkat dan gaya opsional. |
| Progresi | `progression=ballad` mengganti akor yang tidak terkunci dengan hasil planner Studio. Pilih pop, jazz, fifths atau ballad. Butuh nada melodi dan skala tujuh nada yang menghasilkan triad. |

Urutan pemrosesan adalah penulisan dan ekspresi, transpose, pembuatan trek serta referensi, lalu gap, progresi, pemetaan lirik otomatis, dan pola Pop. Perubahan generator pada versi mendatang dapat memengaruhi hasil URL teks. Pilih **Bagikan** atau `--native` untuk menyimpan hasil musik yang sudah terbentuk.

## 5. CLI dan proyek Studio

Jalankan Node 22+ dari akar repo. Pembuatan tautan bekerja luring tanpa instalasi paket.

```sh
node tools/compose.mjs --file examples/expressive.txt --json
node tools/compose.mjs --file examples/expressive.txt --export > draft.melodi.json
node tools/compose.mjs --project draft.melodi.json --transpose -2
node tools/compose.mjs --check "https://megaalive.github.io/melodi/?song=C.E4:360.G4.C5.-&bend=3:whole-release" --json
```

- `--file -` membaca teks dari stdin. `--project -` membaca JSON Studio dari stdin. `--export` mengeluarkan JSON proyek tanpa membuat tautan. Gunakan nama berkas keluaran baru.
- `--check "URL"` membaca tautan yang ada secara lokal. Tambahkan `--transpose N` untuk memindahkan lagu tersebut. Saat menulis teks baru, gunakan salah satu dari transpose di dalam skor atau flag CLI.
- Default mencetak tautan yang lebih pendek. `--native` memaksa format Studio. `--json` menampilkan url, nativeUrl, readableUrl jika ada, jumlah elemen musik, seconds sampai akhir data dan loopSeconds untuk rentang otomatis. Salin URL secara utuh. Kesalahan menghasilkan kode keluar 1 dan pesan di stderr.
- Batas format teks adalah 64 birama, 16 slot per birama, 256 akor manual, 2048 hit manual, satu trek drum, 8192 referensi, judul 120 karakter, isi song 32768 karakter, dan kueri terenkode 65536 karakter. Panjang URL praktis juga bergantung pada browser dan layanan pesan. Gunakan berkas untuk proyek yang terlalu panjang. Format Studio v7 memiliki batas terpisah sebesar 64 KiB payload dan 512 KiB data setelah dekompresi.
- Untuk mempertahankan proyek yang kompleks, ekspor JSON, edit bidang yang dituju, lalu baca dengan `--project`. Pertahankan schemaVersion, ID, relasi antarnada, trek dan semua properti lain. Tautan Studio membangun ulang ID dan mempertahankan relasi musik. Jangan sertakan informasi rahasia di URL.

## 6. Fitur sesi dan hasil yang bisa dibagikan

| Fitur Studio | Apa yang ikut ke tautan |
|---|---|
| Ide, rekam take, variasi, lanjutan motif, tap tempo | Nada dan tempo yang diterapkan ke lagu. Papan ide, metronom, input perangkat dan kalibrasi tetap lokal. |
| Piano Roll, salin/tempel, geser, transpose, durasi, expression lane, lock | Data nada setelah diedit. Seleksi, snap, zoom, undo/redo dan clipboard tetap lokal. |
| Saran harmoni, progresi, kandidat gap dan audisi | Akor atau nada yang diterima. Kandidat yang masih berupa pratinjau tidak ikut. |
| Notasi, lirik, Guitar TAB, fretboard | Semua membaca melodi yang sama. Tampilan, pilihan posisi gitar, dan tata letak tidak menjadi trek tambahan. Notasi dapat menyederhanakan waktu yang tidak pas pada grid. |
| Drum Roll dan mixer | Pukulan, ekspresi dan level tersimpan. Mute, Solo, posisi pemutar, loop, follow dan mode tampilan tetap lokal. |
| Proyek, pustaka browser, draf | Tautan membuka sesi sementara. Setelah mengedit, bagikan ulang atau simpan secara eksplisit. |

Untuk integrasi di halaman lihat [kontrak perintah Studio](../README.md#browser-automation-contract). `window.melodi.getState().availableActions` berisi perintah inti. `window.melodi.commands.getSong()` membaca salinan lagu, `exportProject()` menghasilkan proyek JSON dan `await window.melodi.commands.getShareUrl()` menghasilkan tautan kanonis tanpa perlu membuka dialog.
