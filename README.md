# Road Twin — Digital Twin, Agentic AI Bridge, dan Blockchain

Road Twin adalah proyek kolaboratif untuk memantau dan mensimulasikan infrastruktur jalan ITS. Aplikasi desktop Electron dan CesiumJS menampilkan jaringan jalan dalam peta 3D, menjalankan simulasi lalu lintas dan sensor, serta menyediakan jalur integrasi agen. Lapisan blockchain menokenisasi identitas segmen jalan dan mencatat bukti integritas dataset pada Ganache lokal.

## Gambaran singkat

- **Digital Twin:** visualisasi jaringan jalan 3D dengan CesiumJS, kendaraan, kondisi jalan, dan objek infrastruktur.
- **Simulasi IoT:** 40 sensor virtual menghasilkan telemetri jalan. Pesan sensor ditandatangani dan diperiksa menggunakan Ed25519; tersedia skenario uji P1–P6.
- **Jalur Agentic AI:** HTTP bridge lokal menyediakan observasi simulasi dan menerima aksi dari agen eksternal. Repository ini menyediakan bridge-nya, bukan runtime/model LLM.
- **Tokenisasi dan integritas dataset:** segmen jalan dapat diberi identitas ERC-721. Kontrak registry mencatat hash SHA-256 dataset untuk setiap segmen dan batch.
- **Penyimpanan hibrida:** CSV dan manifest JSON disimpan sebagai berkas lokal (*off-chain*); blockchain menyimpan hash dan bukti transaksi, bukan isi berkas.

Alur ringkas: Digital Twin menghasilkan observasi simulasi dan ekspor dataset; agen eksternal dapat membaca observasi serta mengirim aksi melalui HTTP bridge; ekspor CSV kemudian di-hash per segmen dan dicatat pada kontrak. Verifikasi integritas blockchain saat ini dijalankan melalui skrip terminal, bukan otomatis oleh agen.

Data jalan merupakan data studi kasus, sedangkan telemetri berasal dari simulator—bukan pengukuran sensor lapangan langsung.

## Prasyarat

- Node.js versi LTS dan npm.
- Koneksi internet untuk memuat peta, terrain, bangunan 3D, dan tile peta.
- Ganache hanya diperlukan untuk menguji fitur blockchain.

## Instalasi dan menjalankan aplikasi

Clone repository, lalu jalankan perintah berikut dari folder proyek:

```powershell
git clone https://github.com/Chrsyls/TA-Jalan-Raya-Desktop-Version.git
cd TA-Jalan-Raya-Desktop-Version
npm.cmd install
npm.cmd run setup
npm.cmd start
```

Jika repository bersifat privat, akun GitHub teman harus sudah diberi akses sebagai collaborator sebelum ia dapat melakukan clone.

`npm run setup` menyalin pustaka Cesium dari `node_modules` ke folder renderer dan membangun antarmuka. `npm start` membangun ulang antarmuka lalu membuka aplikasi desktop.

Jika PowerShell menolak perintah `npm` karena kebijakan eksekusi skrip, gunakan `npm.cmd` seperti pada contoh. Di macOS atau Linux, gunakan `npm` biasa.

Untuk menjalankan aplikasi tanpa batas FPS bawaan:

```powershell
npm.cmd run start:uncapped
```

## Integrasi Agentic AI

Saat aplikasi berjalan, mesin simulasi menyediakan HTTP bridge lokal di `http://127.0.0.1:8787`. Bridge ini ditujukan untuk agen eksternal yang perlu membaca keadaan simulasi atau mengirim aksi. Endpoint yang tersedia:

| Metode dan endpoint | Kegunaan |
|---|---|
| `GET /api/env/observe` | Membaca observasi simulasi terkini |
| `POST /api/env/act` | Mengirim aksi seperti `ISOLATE_SENSOR`, `RESTORE_SENSOR`, `TRIGGER_ROADWORK`, `SET_THRESHOLD`, atau `SET_DATASET_CAP` |
| `POST /api/env/reset` | Memulai ulang misi simulasi |
| `POST /api/env/export` | Mengekspor dataset simulasi |

Contoh membaca observasi dan mengirim aksi melalui PowerShell:

```powershell
Invoke-RestMethod http://127.0.0.1:8787/api/env/observe

$body = @{ action = "ISOLATE_SENSOR"; sensor_id = "N-001" } | ConvertTo-Json
Invoke-RestMethod -Method Post `
  -Uri http://127.0.0.1:8787/api/env/act `
  -ContentType "application/json" `
  -Body $body
```

Bridge hanya terikat ke `127.0.0.1` dan aktif ketika proses simulasi berjalan. Runtime agen atau model LLM dapat dijalankan terpisah dan berkomunikasi dengan endpoint ini.

### Peta dan token Cesium

Aplikasi membutuhkan internet untuk tile peta, terrain Cesium, dan bangunan 3D. Token Cesium ion dapat diberikan melalui environment variable `CESIUM_ION_TOKEN` jika layanan yang digunakan memerlukannya. Kunci CARTO bersifat opsional dan dapat diatur melalui **Layers → Map style → CARTO API key**; jangan menaruh kunci pribadi ke dalam source code atau commit Git.

## Menjalankan fitur blockchain dengan Ganache

1. Buka Ganache dan jalankan workspace lokal dengan RPC `http://127.0.0.1:7545` dan Network ID `5777`. Konfigurasi Ganache Quickstart umumnya menggunakan Chain ID `1337`.
2. Dari terminal proyek, kompilasi kontrak:

   ```powershell
   npm.cmd run contract:compile
   ```

3. Jalankan pengujian kontrak (Ganache harus tetap aktif):

   ```powershell
   npm.cmd run contract:test
   ```

4. Deploy kontrak dan tokenisasi segmen yang terdaftar:

   ```powershell
   npm.cmd run contract:deploy
   ```

5. Biarkan Ganache tetap aktif, lalu jalankan Road Twin. Pada panel **Data & Security**, gunakan **Export dataset**. Aplikasi menghasilkan CSV dan manifest JSON. Segmen yang belum memiliki token akan ditokenisasi, lalu hash dataset tiap segmen dicatat dalam transaksi batch.

Kontrak `RoadAssetToken` menyediakan identitas ERC-721 untuk segmen jalan. `DatasetIntegrityRegistry` mencatat hash SHA-256 per token dan batch. Transaksi deployment, tokenisasi, dan pencatatan hash membentuk blok pada Ganache; pemanggilan verifikasi baca saja tidak membuat blok baru.

Jika Ganache tidak aktif, ekspor CSV tetap dapat dilakukan, tetapi pencatatan blockchain gagal dan status kegagalan dicantumkan pada manifest. Gunakan jaringan dan deployment Ganache yang sama saat memverifikasi dataset.

## Memverifikasi CSV dan manifest

Simpan CSV dan manifest hasil ekspor tanpa mengubah atau menyimpan ulang CSV melalui aplikasi spreadsheet. Perubahan nilai, urutan baris, header, atau format CSV dapat mengubah hash.

Di PowerShell, arahkan kedua environment variable ke berkas hasil ekspor, lalu jalankan verifier:

```powershell
$env:ROADTWIN_DATASET_FILE = (Resolve-Path ".\ltpp-dataset.csv").Path
$env:ROADTWIN_MANIFEST_FILE = (Resolve-Path ".\ltpp-dataset.csv.manifest.json").Path
npm.cmd run contract:verify-manifest
```

Verifier menghitung ulang hash per segmen dari CSV, kemudian memeriksa nilai dalam manifest, identitas token dan batch, receipt/event transaksi, serta catatan pada Ganache. Hasil keseluruhan hanya cocok jika pemeriksaan berkas dan bukti blockchain sama-sama sesuai. Verifikasi ini membuktikan kecocokan dengan hash yang dicatat; bukan membuktikan bahwa data sensor benar sebelum dicatat.

## Kunci simulasi dan keamanan

`private/keys.json` adalah berkas lokal opsional dan diabaikan oleh Git. Jika tidak tersedia, simulator memakai kunci fallback deterministik untuk sensor virtual agar clone baru tetap dapat dijalankan. Kunci fallback hanya untuk simulasi dan **bukan** kunci produksi. Jangan commit private key, mnemonic, token API, atau kredensial akun Ganache.

Jangan gunakan konfigurasi Ganache lokal sebagai jaringan produksi. Akun dan kunci Ganache pada lingkungan pengembangan hanya untuk pengujian.

## Perintah pengujian

Jalankan perintah dari terminal di folder proyek:

```powershell
npm.cmd test
npm.cmd run test:manifest
npm.cmd run test:asset-id
npm.cmd run test:asset-tokenization
npm.cmd run test:viewer
```

`npm.cmd run contract:test` menguji kontrak dan memerlukan Ganache aktif. `npm.cmd run dist` dapat digunakan untuk membangun installer sesuai sistem operasi.

## Struktur folder

| Folder/file | Kegunaan |
|---|---|
| `contracts/` | Kontrak ERC-721 dan registry hash dataset |
| `migrations/` | Skrip deployment dan tokenisasi awal |
| `data/` | Geometri jalan, segmen, sensor, dan data pendukung |
| `models/` | Model 3D kendaraan |
| `renderer/` | Antarmuka Electron dan visualisasi CesiumJS |
| `shared/` | Logika visualisasi, dataset, dan simulasi bersama |
| `sim/` | Mesin simulasi, worker, dan verifikasi pesan sensor |
| `scripts/` | Setup Cesium, build, ekspor, deployment/verifikasi terkait data |
| `test/`, `tests/` | Pengujian kontrak, simulator, dan antarmuka |
