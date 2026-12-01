import React, { useState, useMemo } from 'react';
import { t, getInitialLanguage } from '../i18n/translations';
import { InventoryItem, Withdrawal } from '../types/inventory';
import { calculateItem, formatRupiah, formatAngka, formatTanggalSederhana } from '../utils/calculator';
import { Plus, Minus, Trash2, Edit2, Search, Calendar, Package, ArrowUpDown, Filter, Sparkles, TrendingUp, CheckCircle2, Settings } from 'lucide-react';
import { QuickAddBar } from './QuickAddBar';

interface InventoryTableProps {
  items: InventoryItem[];
  onAdd: (item: Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  globalSavePercentMonthly: number;
  modalAwal: number;
  saldoKasSaatIni: number;
  withdrawals?: Withdrawal[];
  onEditItem: (item: InventoryItem) => void;
  onDeleteItem: (id: string) => void;
  onUpdateSoldQty: (id: string, delta: number) => void;
  onSetSoldQty: (id: string, qty: number) => void;
  onClearAll: () => void;
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
}

export const InventoryTable: React.FC<InventoryTableProps> = ({
  items,
  onAdd,
  globalSavePercentMonthly,
  modalAwal,
  saldoKasSaatIni,
  withdrawals = [],
  onEditItem,
  onDeleteItem,
  onUpdateSoldQty,
  onSetSoldQty,
  onClearAll,
  selectedMonth,
  onSelectMonth,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [modalQuickSoldItem, setModalQuickSoldItem] = useState<InventoryItem | null>(null);
  const [quickSoldInputVal, setQuickSoldInputVal] = useState<number>(0);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  // Extract unique months from items
  const availableMonths = useMemo(() => {
    const monthSet = new Set<string>();
    items.forEach((item) => {
      const dateStr = item.tanggalInput || new Date(item.createdAt).toISOString().slice(0, 7);
      const ym = dateStr.slice(0, 7); // YYYY-MM
      if (ym) monthSet.add(ym);
    });
    return Array.from(monthSet).sort().reverse();
  }, [items]);

  // Saldo per baris mengikuti urutan waktu pembelian, penjualan, dan penarikan.
  const runningCashMap = useMemo(() => {
    type CashEvent =
      | { kind: 'item'; item: InventoryItem; at: number; createdAt: number }
      | { kind: 'withdrawal'; withdrawal: Withdrawal; at: number; createdAt: number };
    const localDate = (value: number) => {
      const d = new Date(value);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const localTime = (value: number) => {
      const d = new Date(value);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
    };
    const toEventTime = (date: string, time: string, fallback: number) => {
      const parts = (time || '00:00:00').replace(/\./g, ':').split(':');
      const safeTime = `${parts[0] || '00'}:${parts[1] || '00'}:${parts[2] || '00'}`;
      const parsed = new Date(`${date}T${safeTime}`).getTime();
      return Number.isFinite(parsed) ? parsed : fallback;
    };
    const events: CashEvent[] = [
      ...items.map((item): CashEvent => {
        const createdAt = Number(item.createdAt) || 0;
        const date = (item.tanggalInput || localDate(createdAt)).slice(0, 10);
        return { kind: 'item', item, at: toEventTime(date, item.waktuInput || localTime(createdAt), createdAt), createdAt };
      }),
      ...withdrawals.map((withdrawal): CashEvent => {
        const createdAt = Number(withdrawal.createdAt) || 0;
        const date = withdrawal.tanggal || localDate(createdAt);
        return { kind: 'withdrawal', withdrawal, at: toEventTime(date, localTime(createdAt), createdAt), createdAt };
      }),
    ].sort((a, b) => {
      if (a.at !== b.at) return a.at - b.at;
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      if (a.kind !== b.kind) return a.kind === 'withdrawal' ? -1 : 1;
      if (a.kind === 'item' && b.kind === 'item') return (a.item.noUrut ?? 0) - (b.item.noUrut ?? 0);
      return 0;
    });
    const map = new Map<string, number>();
    let cash = Number.isFinite(Number(modalAwal)) ? Number(modalAwal) : 0;
    for (const event of events) {
      if (event.kind === 'withdrawal') {
        cash -= Math.max(0, Number(event.withdrawal.nominal) || 0);
        continue;
      }
      const item = event.item;
      const calc = calculateItem(item);
      const rawBuy = Number(item.hargaBeli);
      const safeBuy = Number.isFinite(rawBuy) ? Math.max(0, rawBuy) : 0;
      cash = cash - safeBuy + calc.totalPendapatanTerjual;
      map.set(item.id, cash);
    }
    return map;
  }, [items, modalAwal, withdrawals]);

  const filteredItems = useMemo(() => {
    const list = items.filter((item) => {
      // Month filter
      if (selectedMonth !== 'all') {
        const itemMonth = (item.tanggalInput || new Date(item.createdAt).toISOString().slice(0, 7)).slice(0, 7);
        if (itemMonth !== selectedMonth) return false;
      }
      // Search query
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        return item.namaBarang.toLowerCase().includes(query) || (item.catatan || '').toLowerCase().includes(query);
      }
      return true;
    });

    // Tampilan tabel terbaru di atas; tanggal dan nomor urut dipakai agar impor bertanggal sama tetap konsisten.
    return [...list].sort((a, b) => {
      const dateA = (a.tanggalInput || new Date(a.createdAt).toISOString().slice(0, 10)).slice(0, 10);
      const dateB = (b.tanggalInput || new Date(b.createdAt).toISOString().slice(0, 10)).slice(0, 10);
      let order = dateA.localeCompare(dateB);
      if (order === 0 && typeof a.noUrut === 'number' && typeof b.noUrut === 'number') {
        order = a.noUrut - b.noUrut;
      } else if (order === 0) {
        order = (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
      }
      return sortOrder === 'asc' ? order : -order;
    });
  }, [items, selectedMonth, searchQuery, sortOrder]);

  // Totals for the filtered list
  const tableTotals = useMemo(() => {
    let totalBeli = 0;
    let totalTerjualUnit = 0;
    let totalKapasitasUnit = 0;
    let totalGain = 0;
    let totalEquitySisa = 0;
    let totalOmzet = 0;

    for (const item of filteredItems) {
      const c = calculateItem(item);
      totalBeli += item.hargaBeli;
      totalTerjualUnit += item.jumlahBarangDijualSatuan;
      totalKapasitasUnit += item.jumlahBarangWadah;
      totalGain += c.totalGainTerjual;
      totalEquitySisa += c.nilaiSisaStok;
      totalOmzet += c.totalPendapatanTerjual;
    }

    return {
      totalBeli,
      totalTerjualUnit,
      totalKapasitasUnit,
      totalGain,
      totalEquitySisa,
      totalOmzet,
    };
  }, [filteredItems]);

  const handleOpenQuickSoldModal = (item: InventoryItem) => {
    setModalQuickSoldItem(item);
    setQuickSoldInputVal(item.jumlahBarangDijualSatuan);
  };

  const handleSaveQuickSoldModal = () => {
    if (modalQuickSoldItem) {
      const val = Math.min(modalQuickSoldItem.jumlahBarangWadah, Math.max(0, Number(quickSoldInputVal) || 0));
      onSetSoldQty(modalQuickSoldItem.id, val);
      setModalQuickSoldItem(null);
    }
  };

  return (
    <div id="cirrel-inventory" className="cirrel-inventory-card w-full min-w-0">
      <div className="cirrel-inventory-quickadd w-full min-w-0 self-stretch">
        <QuickAddBar onAdd={onAdd} existingItems={items} globalSavePercentMonthly={globalSavePercentMonthly} />
      </div>
      {/* Table Toolbar & Filters */}
      <div className="cirrel-inventory-toolbar w-full min-w-0 self-stretch">
        <div className="cirrel-inventory-toolbar-row flex items-center justify-between gap-3 flex-nowrap w-full min-w-0">
          <div className="cirrel-inventory-toolbar-filters flex items-center gap-2 flex-nowrap min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)] shrink-0" />
            <h2 className="cirrel-inventory-heading">
              {t('table.title')}
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-400">
            · {filteredItems.length} {t('table.itemsCount')}
          </span>

          {/* Month Filter Buttons */}
          <div className="flex items-center gap-1.5 sm:ml-2 flex-nowrap shrink-0">
            <button
              onClick={() => onSelectMonth('all')}
              className={`px-3 py-1.5 text-xs rounded-xl font-mono transition-all cursor-pointer ${
                selectedMonth === 'all'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold shadow-xs'
                  : 'bg-slate-900/80 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              {t('table.allPeriods')}
            </button>
            {availableMonths.map((ym) => {
              const [year, month] = ym.split('-');
              const monthName = new Date(Number(year), Number(month) - 1).toLocaleDateString(getInitialLanguage() === 'en' ? 'en-US' : 'id-ID', { month: 'short', year: 'numeric' });
              return (
                <button
                  key={ym}
                  onClick={() => onSelectMonth(ym)}
                  className={`px-3 py-1.5 text-xs rounded-xl font-mono transition-all cursor-pointer ${
                    selectedMonth === ym
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold shadow-xs'
                      : 'bg-slate-900/80 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {monthName}
                </button>
              );
            })}
          </div>
        {/* Search & Reset Utility */}
        <div className="cirrel-inventory-toolbar-actions flex items-center gap-2 flex-nowrap flex-1 min-w-[320px] max-w-[560px]">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('table.searchPlaceholder')}
              className="w-full pl-9 pr-8 py-2 text-xs bg-slate-950/80 border border-slate-700/70 text-slate-100 placeholder:text-slate-500 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30 font-mono transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>

          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-mono font-medium text-slate-300 hover:text-rose-300 bg-rose-950/20 hover:bg-rose-950/50 border border-rose-900/40 hover:border-rose-500/50 rounded-xl cursor-pointer transition-all whitespace-nowrap active:scale-95"
              title={t('table.clearAllTitle')}
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              <span>{t('table.clearAll')}</span>
            </button>
          )}
        </div>
        </div>
      </div>

      {/* Main Luxury Dark Table */}
      <div className="cirrel-inventory-table-wrap w-full min-w-0 self-stretch">
        <table className="wp-inventory-table cirrel-inventory-table">
          <thead>
            <tr>
              <th 
                className="py-3.5 px-3 text-center w-14 text-slate-400 font-mono text-[10px] tracking-wider select-none uppercase cursor-pointer hover:text-emerald-300 transition-colors"
                onClick={() => setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}
                title={`Urutan: ${sortOrder === 'desc' ? t('table.sortNewest') : t('table.sortOldest')} ${t('table.sortHint')}`}
              >
                <div className="flex items-center justify-center gap-1">
                  <span>#</span>
                  <ArrowUpDown className="w-3 h-3 text-emerald-400" />
                </div>
              </th>
              <th className="py-3.5 px-4 min-w-[200px]">{t('table.itemTime')}</th>
              <th className="py-3.5 px-3 text-center min-w-[100px]">{t('table.package')}</th>
              <th className="py-3.5 px-3 text-right min-w-[115px]">{t('table.buyCapital')}</th>
              <th className="py-3.5 px-3 text-center min-w-[170px] bg-slate-950 text-emerald-300 font-bold border-l border-r border-slate-800">
                {t('table.sold')}
              </th>
              <th className="py-3.5 px-3 text-right min-w-[105px]">{t('table.sellPrice')}</th>
              <th className="py-3.5 px-3 text-right min-w-[125px] text-emerald-400 font-bold">
                {t('table.profit')}
              </th>
              <th className="py-3.5 px-3 text-right min-w-[135px] text-amber-300 font-bold">
                {t('table.revenue')}
              </th>
              <th className="py-3.5 px-4 text-right min-w-[145px] bg-emerald-950/40 text-emerald-300 font-bold border-l border-r border-emerald-500/25">
                {t('table.remainingCash')}
              </th>
              <th className="py-3.5 px-3 text-center min-w-[70px] text-slate-500">{t('table.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {filteredItems.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-20 px-4 text-center">
                  <div className="max-w-md mx-auto space-y-2.5 text-slate-400">
                    <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700/80 flex items-center justify-center mx-auto text-slate-400">
                      <Package className="w-6 h-6 stroke-1" />
                    </div>
                    <p className="text-sm font-semibold text-slate-200">
                      {searchQuery || selectedMonth !== 'all' ? t('table.noMatches') : t('table.noTransactions')}
                    </p>
                    <p className="text-xs text-slate-400 leading-relaxed font-sans">
                      {t('table.emptyHint')}
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              filteredItems.map((item, index) => {
                const calc = calculateItem(item);
                const tanggalTampil = formatTanggalSederhana(item.tanggalInput || item.createdAt);
                const jamTampil = item.waktuInput ? item.waktuInput.slice(0, 5) : new Date(item.createdAt).toLocaleTimeString(getInitialLanguage() === 'en' ? 'en-US' : 'id-ID', { hour: '2-digit', minute: '2-digit' });
                const rowSisaKas = runningCashMap.get(item.id) ?? modalAwal;
                const jumlahUnitAman = Number.isFinite(Number(item.jumlahBarangWadah)) && Number(item.jumlahBarangWadah) > 0 ? Number(item.jumlahBarangWadah) : 1;
                const jumlahTerjualAman = Math.min(jumlahUnitAman, Math.max(0, Number(item.jumlahBarangDijualSatuan) || 0));
                const sisaUnit = calc.sisaStokSatuan;
                const soldPercent = Math.min(100, Math.max(0, Math.round((jumlahTerjualAman / jumlahUnitAman) * 100)));

                return (
                  <tr key={item.id}>
                    {/* NO */}
                    <td className="py-4 px-3 text-center align-middle font-mono font-bold text-slate-400 text-xs">
                      {index + 1}
                    </td>

                    {/* {t('table.itemTime')} (HERO COLUMN) */}
                    <td className="py-4 px-4 align-middle">
                      <div className="font-semibold text-slate-100 text-sm tracking-tight group-hover:text-emerald-300 transition-colors font-sans">
                        {item.namaBarang}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono mt-1 flex-wrap">
                        <span>{tanggalTampil}</span>
                        <span>·</span>
                        <span>{jamTampil}</span>
                        {item.catatan && (
                          <>
                            <span>·</span>
                            <span className="text-slate-400 italic max-w-[160px] truncate" title={item.catatan}>
                              {item.catatan}
                            </span>
                          </>
                        )}
                      </div>
                    </td>

                    {/* {t('table.package')} & ISI */}
                    <td className="py-4 px-3 text-center align-middle font-mono whitespace-nowrap">
                      <div className="inline-flex items-baseline justify-center gap-1.5 whitespace-nowrap">
                        <span className="font-bold text-slate-100 text-xs tabular-nums">{formatAngka(item.jumlahBarangWadah, 2)} {item.satuanUnit || 'pcs'}</span>
                        <span className="text-[11px] text-slate-400">{t('table.perOne')} {item.satuanWadah || t('table.containerFallback')}</span>
                      </div>
                    </td>

                    {/* {t('table.buyCapital')} */}
                    <td className="py-4 px-3 text-right align-middle font-mono tabular-nums">
                      <div className="font-semibold text-slate-100 text-xs">{formatRupiah(item.hargaBeli)}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        @{formatRupiah(calc.hppSatuan)}/{item.satuanUnit || 'pcs'}
                      </div>
                    </td>

                    {/* PENJUALAN / TERJUAL — compact single-line stepper */}
                    <td className="py-3 px-2 text-center align-middle bg-slate-950/25 border-l border-r border-slate-800/70">
                      <div className="flex flex-col items-center gap-1.5 min-w-[132px]">
                        <div className="inline-flex items-center justify-center gap-1.5 w-full">
                          <button
                            type="button"
                            onClick={() => onUpdateSoldQty(item.id, -1)}
                            disabled={jumlahTerjualAman <= 0}
                            title={t('table.decreaseSold')}
                            aria-label={`Kurangi penjualan ${item.namaBarang}`}
                            className="w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800/90 text-slate-200 hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min="0"
                            max={jumlahUnitAman}
                            value={jumlahTerjualAman}
                            step="any"
                            inputMode="decimal"
                            aria-label={`Jumlah ${item.namaBarang} terjual`}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              const val = Number.isFinite(parsed) ? Math.min(jumlahUnitAman, Math.max(0, parsed)) : 0;
                              onSetSoldQty(item.id, val);
                            }}
                            className="h-8 w-12 min-w-0 rounded-lg border border-slate-700 bg-slate-900 text-center font-mono text-sm font-bold tabular-nums text-white outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                            title={t('table.typeSold')}
                          />
                          <button
                            type="button"
                            onClick={() => onUpdateSoldQty(item.id, 1)}
                            disabled={jumlahTerjualAman >= jumlahUnitAman}
                            title={t('table.increaseSold')}
                            aria-label={`Tambah penjualan ${item.namaBarang}`}
                            className="w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800/90 text-slate-200 hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenQuickSoldModal(item)}
                            title={t('table.setSold')}
                            aria-label={t('table.setSold')}
                            className="w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800/70 text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
                          >
                            <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="w-full max-w-[132px] space-y-1">
                          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-[width] duration-300"
                              style={{ width: `${soldPercent}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10px] leading-tight text-slate-400 tabular-nums">
                            <span>{soldPercent}% {t('table.soldPercent')}</span>
                            <span>{t('table.remaining')} <strong className="text-slate-200">{formatAngka(sisaUnit, 2)}</strong></span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* {t('table.sellPrice')} */}
                    <td className="py-4 px-3 text-right align-middle font-mono tabular-nums">
                      <div className="font-semibold text-slate-100 text-xs">
                        {formatRupiah(item.hargaJualSatuan)}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        per {item.satuanUnit || 'pcs'}
                      </div>
                    </td>

                    {/* GAIN (LABA BERSIH) */}
                    <td className="py-4 px-3 text-right align-middle font-mono tabular-nums">
                      {calc.totalGainTerjual > 0 ? (
                        <div>
                          <div className="text-emerald-400 font-bold text-xs drop-shadow-[0_0_8px_rgba(52,211,153,0.3)]">
                            +{formatRupiah(calc.totalGainTerjual)}
                          </div>
                          <div className="text-[11px] text-emerald-500 font-medium mt-0.5">
                            +{formatRupiah(calc.gainSatuan)}/unit (margin {formatAngka(calc.marginPersen, 0)}%)
                          </div>
                        </div>
                      ) : calc.totalGainTerjual < 0 ? (
                        <div>
                          <div className="text-rose-400 font-bold text-xs">
                            {formatRupiah(calc.totalGainTerjual)}
                          </div>
                          <div className="text-[11px] text-rose-400 mt-0.5">
                            {formatRupiah(calc.gainSatuan)}/unit ({formatAngka(calc.marginPersen, 0)}%)
                          </div>
                        </div>
                      ) : (
                        <div>
                          <div className="text-slate-300 text-xs">Rp 0</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {Number(item.jumlahBarangDijualSatuan) > 0 ? t('table.breakEven') : t('table.notSoldYet')}
                          </div>
                        </div>
                      )}
                    </td>

                    {/* {t('table.revenue')} & NILAI STOK TERSISA */}
                    <td className="py-4 px-3 text-right align-middle font-mono tabular-nums">
                      <div className="font-bold text-amber-300 text-xs">
                        {formatRupiah(calc.totalSetelahUntungTerjual)}
                      </div>
                      <div className="text-[10px] text-cyan-300/80 mt-0.5">
                        Nilai stok: {formatRupiah(calc.nilaiSisaStok)}
                      </div>
                    </td>

                    {/* {t('table.remainingCash')} (STATUS GLOW PILL) */}
                    <td className="py-4 px-4 text-right align-middle font-mono tabular-nums bg-emerald-950/20 border-l border-r border-emerald-500/15" title="Saldo kas kumulatif setelah transaksi barang ini, termasuk penarikan yang terjadi sebelumnya.">
                      <div className="inline-block">
                        <span className={`inline-flex items-center px-3 py-1 rounded-xl text-xs font-extrabold shadow-sm ${
                          rowSisaKas < 0 
                            ? 'bg-rose-950/70 text-rose-300 border border-rose-500/40 shadow-rose-950/30' 
                            : 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/40 shadow-emerald-950/30'
                        }`}>
                          {formatRupiah(rowSisaKas)}
                        </span>
                      </div>
                    </td>

                    {/* AKSI */}
                    <td className="py-4 px-3 text-center align-middle">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => onEditItem(item)}
                          title={t('table.editItem')}
                          className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteItem(item.id)}
                          title={`Hapus ${item.namaBarang}`}
                          className="p-1.5 text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 rounded-lg border border-transparent hover:border-rose-500/40 transition-all cursor-pointer active:scale-90"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>

          {/* Table Summary Footer Row (Clear & Harmonious) */}
          {filteredItems.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={3} className="py-4 px-4 text-left font-bold uppercase tracking-wider text-slate-300">
                  {t('table.totalSummary')} ({filteredItems.length} {t('table.items')}):
                </td>
                <td className="py-4 px-3 text-right font-bold text-slate-100">
                  {formatRupiah(tableTotals.totalBeli)}
                </td>
                <td className="py-4 px-3 text-center font-bold text-slate-200">
                  {tableTotals.totalTerjualUnit} / {tableTotals.totalKapasitasUnit} <span className="text-slate-400 text-[10px]">{t('table.unitsSold')}</span>
                </td>
                <td className="py-4 px-3 text-right text-slate-500 font-normal">
                  -
                </td>
                <td className="py-4 px-3 text-right font-extrabold text-emerald-400 drop-shadow-[0_0_10px_rgba(52,211,153,0.4)]">
                  +{formatRupiah(tableTotals.totalGain)}
                </td>
                <td className="py-4 px-3 text-right font-extrabold text-amber-300">
                  {formatRupiah(tableTotals.totalOmzet)}
                </td>
                <td className="py-4 px-4 text-right font-extrabold bg-emerald-950/70 text-emerald-300 border-l border-r border-emerald-500/30">
                  {formatRupiah(saldoKasSaatIni)}
                </td>
                <td></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Quick Sold Modal Dialog */}
      {modalQuickSoldItem && (() => {
        const tempItem: InventoryItem = {
          ...modalQuickSoldItem,
          jumlahBarangDijualSatuan: Math.min(modalQuickSoldItem.jumlahBarangWadah, Math.max(0, Number(quickSoldInputVal) || 0)),
        };
        const tempCalc = calculateItem(tempItem);

        return (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSaveQuickSoldModal();
              } else if (e.key === 'Escape') {
                setModalQuickSoldItem(null);
              }
            }}
          >
            <div className="bg-slate-900 border border-slate-700/80 text-slate-100 rounded-2xl shadow-2xl w-full max-w-md p-6 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-base font-bold text-white tracking-tight">
                    {t('table.soldUnitsInput')}: {modalQuickSoldItem.namaBarang}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1 font-mono">
                    {t('table.containerCapacity')}: <strong className="text-emerald-400">{modalQuickSoldItem.jumlahBarangWadah} unit</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalQuickSoldItem(null)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-mono font-semibold text-slate-300 mb-2">
                    {t('table.soldUnitsAlready')}:
                  </label>
                  
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setQuickSoldInputVal(Math.max(0, (Number(quickSoldInputVal) || 0) - 1))}
                      disabled={Number(quickSoldInputVal) <= 0}
                      className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer border border-slate-700 transition-colors"
                    >
                      <Minus className="w-4 h-4" />
                    </button>

                    <input
                      type="number"
                      min="0"
                      max={modalQuickSoldItem.jumlahBarangWadah}
                      value={quickSoldInputVal}
                      onChange={(e) => setQuickSoldInputVal(Math.min(modalQuickSoldItem.jumlahBarangWadah, Math.max(0, Number(e.target.value) || 0)))}
                      className="flex-1 text-center py-2.5 text-2xl font-mono font-extrabold text-white bg-slate-950 border border-slate-700 rounded-xl focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
                      autoFocus
                    />

                    <button
                      type="button"
                      onClick={() => setQuickSoldInputVal(Math.min(modalQuickSoldItem.jumlahBarangWadah, (Number(quickSoldInputVal) || 0) + 1))}
                      disabled={Number(quickSoldInputVal) >= modalQuickSoldItem.jumlahBarangWadah}
                      className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer border border-slate-700 transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="mt-3">
                    <input
                      type="range"
                      min="0"
                      max={modalQuickSoldItem.jumlahBarangWadah}
                      value={quickSoldInputVal}
                      onChange={(e) => setQuickSoldInputVal(Number(e.target.value))}
                      className="w-full accent-emerald-500 cursor-pointer bg-slate-800 rounded-lg"
                    />
                    <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-1">
                      <span>{t('table.noneSoldYet')}</span>
                      <span>{t('table.stockDepleted')} ({modalQuickSoldItem.jumlahBarangWadah} {t('table.unit')})</span>
                    </div>
                  </div>
                </div>

                <div className="p-3.5 bg-slate-950/80 rounded-xl border border-slate-800 space-y-2 text-xs font-mono">
                  <div className="flex justify-between text-slate-400">
                    <span>{t('table.stockRemainingLabel')}</span>
                    <span className="font-bold text-slate-200">
                      {modalQuickSoldItem.jumlahBarangWadah - (Number(quickSoldInputVal) || 0)} unit
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>{t('table.profitFromSold')}</span>
                    <span className="font-bold text-emerald-400">
                      +{formatRupiah(tempCalc.totalGainTerjual)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>{t('table.currentBusinessValue')}</span>
                    <span className="font-bold text-amber-300">
                      {formatRupiah(tempCalc.totalSetelahUntungTerjual)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalQuickSoldItem(null)}
                    className="px-4 py-2 text-xs font-mono font-semibold text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                  >
                    {t('table.cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveQuickSoldModal}
                    className="px-4 py-2 text-xs font-mono font-bold text-slate-950 bg-emerald-500 hover:bg-emerald-400 rounded-xl shadow-md transition-colors cursor-pointer"
                  >
                    {t('table.applyChanges')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
