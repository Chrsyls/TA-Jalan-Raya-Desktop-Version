/**
 * shared/billboard-ui.js
 * Popup glassmorphism untuk menampilkan status penyewaan billboard, harga, revenue,
 * serta tombol "Rent with Crypto" yang siap dihubungkan ke wallet / smart contract.
 */

const formatIDR = val =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(val || 0);

/**
 * Menampilkan popup detail penyewaan billboard.
 * @param {Object} bb - Objek billboard dari data/billboards.json
 * @param {Object} opts
 * @param {Function} [opts.onRentWithCrypto] - Callback async(bb, selectedToken) untuk integrasi Web3/Crypto teman Anda
 * @param {Function} [opts.onStatusUpdated] - Callback(bb) setelah status berubah menjadi RENTED
 */
export function showBillboardPopup(bb, opts = {}) {
  if (!bb) return;

  // Pastikan popup lama ditutup
  const old = document.getElementById('billboard-rental-popup');
  if (old) old.remove();

  const rental = bb.rental || {
    status: 'AVAILABLE',
    tenant: null,
    monthly_price_idr: 2500000,
    monthly_price_usdc: 156.25,
    accepted_crypto: ['USDC', 'ETH', 'SOL'],
    months_active: 0,
    total_revenue_idr: 0,
    total_revenue_usdc: 0
  };

  const isAvailable = rental.status === 'AVAILABLE';
  const tokens = Array.isArray(rental.accepted_crypto) && rental.accepted_crypto.length
    ? rental.accepted_crypto
    : ['USDC', 'ETH', 'SOL'];

  const popup = document.createElement('div');
  popup.id = 'billboard-rental-popup';
  popup.style.cssText = [
    'position:fixed',
    'right:20px',
    'bottom:84px',
    'z-index:10000',
    'width:300px',
    'background:rgba(15,23,42,0.88)',
    'backdrop-filter:blur(12px)',
    '-webkit-backdrop-filter:blur(12px)',
    'color:#f8fafc',
    'border:1px solid rgba(255,255,255,0.16)',
    'border-radius:14px',
    'padding:14px 16px',
    'box-shadow:0 16px 40px rgba(0,0,0,0.45)',
    'font-family:system-ui,-apple-system,sans-serif',
    'font-size:12px'
  ].join(';');

  const statusColor = isAvailable ? '#10b981' : '#f59e0b';
  const statusBg = isAvailable ? 'rgba(16,185,129,0.18)' : 'rgba(245,158,11,0.18)';

  popup.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <div>
        <div style="font-size:14px;font-weight:700;letter-spacing:0.2px;">${bb.id}</div>
        <div style="font-size:11px;color:#94a3b8;">${bb.seg || 'Ruas ITS'}</div>
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <span style="padding:3px 8px;border-radius:999px;font-size:10px;font-weight:700;color:${statusColor};background:${statusBg};border:1px solid ${statusColor}44;">
          ${rental.status}
        </span>
        <button id="bb-close-btn" style="background:transparent;border:none;color:#94a3b8;font-size:16px;cursor:pointer;line-height:1;">&times;</button>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
      <div style="background:rgba(255,255,255,0.05);padding:8px;border-radius:8px;">
        <div style="font-size:10px;color:#94a3b8;">Harga / Bulan</div>
        <div style="font-weight:700;margin-top:2px;">${formatIDR(rental.monthly_price_idr)}</div>
        <div style="font-size:10px;color:#38bdf8;">${rental.monthly_price_usdc} USDC</div>
      </div>
      <div style="background:rgba(255,255,255,0.05);padding:8px;border-radius:8px;">
        <div style="font-size:10px;color:#94a3b8;">Total Revenue</div>
        <div style="font-weight:700;margin-top:2px;color:#34d399;">${formatIDR(rental.total_revenue_idr)}</div>
        <div style="font-size:10px;color:#94a3b8;">${rental.total_revenue_usdc} USDC (${rental.months_active} bln)</div>
      </div>
    </div>

    <div style="background:rgba(255,255,255,0.04);padding:8px 10px;border-radius:8px;margin-bottom:10px;">
      <div style="font-size:10px;color:#94a3b8;">Penyewa Saat Ini</div>
      <div style="font-weight:600;margin-top:2px;">${rental.tenant || 'Belum disewa (Tersedia)'}</div>
    </div>

    ${isAvailable ? `
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px;">
        <label style="font-size:11px;color:#cbd5e1;white-space:nowrap;">Bayar pakai:</label>
        <select id="bb-crypto-token" style="flex:1;background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,0.2);border-radius:6px;padding:4px 8px;font-size:11px;">
          ${tokens.map(t => `<option value="${t}">${t}</option>`).join('')}
        </select>
      </div>
      <button id="bb-rent-crypto-btn" style="width:100%;padding:8px 12px;border:none;border-radius:8px;background:linear-gradient(135deg,#0ea5e9,#6366f1);color:#fff;font-weight:700;font-size:12px;cursor:pointer;">
        Rent with Crypto
      </button>
      <div id="bb-tx-status" style="font-size:10px;color:#94a3b8;margin-top:6px;text-align:center;">
        Menunggu koneksi wallet / smart contract.
      </div>
    ` : `
      <div style="font-size:11px;color:#94a3b8;text-align:center;padding:6px;border-radius:8px;background:rgba(255,255,255,0.04);">
        Billboard ini sedang aktif disewa.
      </div>
    `}
  `;

  document.body.appendChild(popup);

  popup.querySelector('#bb-close-btn').onclick = () => popup.remove();

  if (isAvailable) {
    const rentBtn = popup.querySelector('#bb-rent-crypto-btn');
    const tokenSel = popup.querySelector('#bb-crypto-token');
    const statusEl = popup.querySelector('#bb-tx-status');

    rentBtn.onclick = async () => {
      const selectedToken = tokenSel.value;
      rentBtn.disabled = true;
      rentBtn.textContent = 'Processing...';
      statusEl.textContent = `Memproses pembayaran ${rental.monthly_price_usdc} ${selectedToken}...`;

      try {
        if (typeof opts.onRentWithCrypto === 'function') {
          // Panggil hook Web3/Crypto dari teman Anda
          const res = await opts.onRentWithCrypto(bb, selectedToken);
          if (res && res.ok) {
            rental.status = 'RENTED';
            rental.tenant = res.tenant || `Crypto Wallet (${selectedToken})`;
            rental.months_active = (rental.months_active || 0) + 1;
            rental.total_revenue_idr = (rental.total_revenue_idr || 0) + rental.monthly_price_idr;
            rental.total_revenue_usdc = Number(((rental.total_revenue_usdc || 0) + rental.monthly_price_usdc).toFixed(2));
            if (typeof opts.onStatusUpdated === 'function') opts.onStatusUpdated(bb);
            showBillboardPopup(bb, opts); // Refresh tampilan popup
          } else {
            statusEl.textContent = res?.error || 'Transaksi dibatalkan.';
            rentBtn.disabled = false;
            rentBtn.textContent = 'Rent with Crypto';
          }
        } else {
          // Placeholder jika modul Crypto teman Anda belum disambungkan
          statusEl.textContent = `Siap disambungkan: hook onRentWithCrypto(${bb.id}, ${selectedToken}) belum terpasang.`;
          rentBtn.disabled = false;
          rentBtn.textContent = 'Rent with Crypto';
        }
      } catch (err) {
        statusEl.textContent = `Error: ${err.message}`;
        rentBtn.disabled = false;
        rentBtn.textContent = 'Rent with Crypto';
      }
    };
  }
}