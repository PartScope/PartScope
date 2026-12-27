import React, { useCallback, useMemo, useState } from 'react'
import {
  Check,
  ChevronDown,
  HardDrive,
  Layers,
  LayoutGrid,
  LocateFixed,
  Minus,
  Plus,
  Trash2,
  Undo2,
} from 'lucide-react'
import { category } from '@partscope/fit/inventory'
import { bayLabel } from '@partscope/fit/storage'
import { asset } from '../../platform/preview.js'
import {
  bayBanks,
  bayCatalog,
  bayItems,
  editBay,
  installedBay,
  isBay,
  loadBay,
  locateTray,
  openFor,
  saveBay,
} from './bay-picker.js'
import './bay-picker.css'

// Keep the loaded units stable across camera movement and tray focus changes.
// The platform can replace its catalog in place when a package is installed.
export function useBayPicker(p, products = []) {
  const changes = isBay(p)
    ? products
        .filter((x) => category[x.type] === 'drive')
        .map((x) => x.id + '@' + x._bundle?.version)
        .join('|')
    : ''
  const catalog = useMemo(() => bayCatalog(p, products), [p, products, changes])
  const id = catalog?.id
  // A new visit restores the disks only. Never replay the last camera command.
  const initial = useMemo(
    () =>
      id
        ? {
            id,
            visit: {},
            items: loadBay(id),
            focusRevision: 0,
            viewRevision: 0,
            viewRequest: null,
          }
        : null,
    [id],
  )
  const [draft, set] = useState(null)
  const state = draft?.visit === initial?.visit ? draft : initial
  const units = useMemo(() => installedBay(catalog, state?.items), [catalog, state?.items])
  const request = useCallback(
    (viewRequest, patch, focused = false) => {
      set((prev) => {
        const base = prev?.visit === initial.visit ? prev : initial
        return {
          ...base,
          ...patch,
          viewRequest,
          viewRevision: base.viewRevision + 1,
          focusRevision: base.focusRevision + Number(focused),
        }
      })
    },
    [initial],
  )
  const focus = useCallback(
    (id) => {
      const seat = locateTray(catalog, id)
      if (!seat) return false
      request('tray', { active: seat.key }, true)
      return true
    },
    [catalog, request],
  )
  return useMemo(() => {
    if (!catalog) return null
    const target = locateTray(catalog, state.active) || catalog.seats[0]
    const mounted = units.find((u) => u.key === target.key)
    const open = mounted ? openFor(catalog, units, mounted.row.id) : []
    const commit = (type, drive) => {
      const items =
        type === 'undo' ? state.previous : editBay(catalog, units, { type, tray: target.key, drive })
      if (!items) return
      const saved = saveBay(catalog.id, items)
      request(type === 'insert' || type === 'remove' ? 'tray' : 'trays', {
        active: target.key,
        items,
        saved,
        previous: type === 'undo' ? null : bayItems(units),
      })
    }
    return {
      id: catalog.id,
      units,
      seats: catalog.seats,
      banks: bayBanks(catalog, units),
      active: target.key,
      activeTray: target.tray,
      focusRevision: state.focusRevision,
      viewRevision: state.viewRevision,
      viewRequest: state.viewRequest,
      overview: () => request('trays'),
      focus,
      target,
      mounted,
      open,
      commit,
      canUndo: !!state.previous,
      saved: state.saved,
      skipped: state.items.length - units.length,
    }
  }, [catalog, state, units, focus, request])
}

function DiskOption({ row, mounted, commit }) {
  const selected = mounted?.row.id === row.id
  const label = selected ? '已装' : mounted ? '替换' : '装入'
  return (
    <button
      type="button"
      className="bayDisk"
      data-bay-drive={row.id}
      aria-pressed={selected}
      aria-label={label + ' ' + row.brand + ' ' + row.name}
      aria-description={
        row.info.form + ' · ' + row.info.height + ' mm' + (row.product ? '' : ' · 尺寸参考，无实体模型')
      }
      onClick={() => {
        if (!selected) commit('insert', row.id)
      }}
    >
      {row.product ? (
        <img src={asset(row.product)} alt="" decoding="async" />
      ) : (
        <span className="bayOutline">
          <HardDrive size={19} />
        </span>
      )}
      <span className="bayDiskText">
        <small>
          {row.brand} · {row.info.form} · {row.info.height} mm
        </small>
        <strong>{row.name}</strong>
        {!row.product && <em>尺寸参考，无实体模型</em>}
      </span>
      <span className="bayChoose">
        {selected && <Check size={13} />}
        {label}
      </span>
    </button>
  )
}

export function BayPicker({ picker }) {
  if (!picker) return null
  const { seats, units, target, active, focus, mounted, commit, open, canUndo, skipped, banks } = picker
  const { seat, compatible, excluded } = target
  const usage = banks.find((b) => b.bank === seat.bank?.id)
  const height = seat.heights?.length ? seat.heights.join(' / ') + ' mm' : '限高 ' + seat.maxHeight + ' mm'
  const shortage = banks.some((b) => b.shortage)
  function overview(event) {
    picker.overview()
    // Only an explicit request to view the trays should interrupt editing
    // on small screens, where the scene sits above the inspector.
    if (window.matchMedia('(max-width: 880px)').matches) {
      const stage = event.currentTarget.closest('.workspace')?.querySelector('.stage')
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      stage?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
    }
  }
  return (
    <section className="bayPicker" aria-label="托盘试装" data-bay-picker={picker.id}>
      <header>
        <h2>托盘试装</h2>
        <span role="status">
          已装 {units.length} · 空位 {seats.length - units.length}
        </span>
        <button type="button" className="bayOverview" title="单独查看全部托盘和已装硬盘" onClick={overview}>
          <LayoutGrid size={14} />
          {units.length ? '查看装盘' : '看全部托盘'}
        </button>
      </header>
      <div
        className="bayTrays"
        role="group"
        aria-label="选择托盘"
        style={{ '--bay-cols': Math.min(seats.length, 8) }}
      >
        {seats.map(({ key, seat, index }) => {
          const drive = units.find((u) => u.key === key)?.row
          const desc = seat.label + ' · ' + (drive ? '已装 ' + drive.name : '空位')
          return (
            <button
              type="button"
              key={key}
              aria-pressed={key === active}
              title={desc}
              aria-label={desc}
              data-bay-tray={key}
              data-loaded={!!drive}
              onClick={() => focus(key)}
            >
              {drive ? <HardDrive size={15} /> : <Plus size={14} />}
              <span>{index + 1}</span>
            </button>
          )
        })}
      </div>
      <div className="bayTarget">
        <button
          type="button"
          title="定位所选托盘"
          aria-label={'定位 ' + seat.label}
          onClick={() => focus(active)}
        >
          <LocateFixed size={14} />
          {seat.label}
        </button>
        {mounted ? (
          <button type="button" onClick={() => commit('remove')}>
            <Minus size={13} />
            取出
          </button>
        ) : (
          <span>空位</span>
        )}
      </div>
      <div className="bayInterface">{[...new Set([bayLabel(seat), ...seat.bus]), height].join(' · ')}</div>
      {compatible.length > 0 ? (
        <div className="bayDisks" role="group" aria-label={'为' + seat.label + '选择硬盘'}>
          {compatible.map((row) => (
            <DiskOption key={row.id} {...{ row, mounted, commit }} />
          ))}
        </div>
      ) : (
        <p className="bayCaution">库内暂时没有适配此托盘的盘。</p>
      )}
      {(units.length > 0 || canUndo || skipped > 0) && (
        <div className="bayActions">
          {mounted && (
            <button
              type="button"
              className="bayFill"
              disabled={!open.length}
              onClick={() => commit('fill')}
              title={'仅在可用空位装入 ' + mounted.row.name + '，保留其他硬盘'}
            >
              <Layers size={15} />
              {open.length
                ? '填满空位 · ' + open.length + ' 个'
                : units.length === seats.length
                  ? '托盘已满'
                  : '其余空位不适用此盘'}
            </button>
          )}
          <button
            type="button"
            aria-label="撤销上次试装"
            title="撤销上次试装"
            disabled={!canUndo}
            onClick={() => commit('undo')}
          >
            <Undo2 size={15} />
            撤销
          </button>
          <button
            type="button"
            aria-label="清空托盘"
            disabled={!units.length && !skipped}
            onClick={() => commit('clear')}
          >
            <Trash2 size={13} />
            清空
          </button>
        </div>
      )}
      {excluded.length > 0 && (
        <details className="bayExcluded">
          <summary>
            不适配此位 · {excluded.length} 款<ChevronDown size={14} />
          </summary>
          {excluded.map(({ row, reason }) => (
            <div key={row.id} data-bay-excluded={row.id}>
              <span>
                {row.brand} · {row.name}
              </span>
              <small>{reason}</small>
            </div>
          ))}
        </details>
      )}
      {seat.bank && (
        <details className="bayBus">
          <summary>
            背板与安装要求
            <ChevronDown size={14} />
          </summary>
          <p>{seat.bank.label}</p>
          {usage?.lanes > 0 && (
            <p>
              已选 {usage.drives.length} 盘，目标 PCIe ×{usage.lanes}
              {Number.isFinite(usage.max) && '，背板 ×' + usage.max}。
            </p>
          )}
          {seat.tray.note && <p>{seat.tray.note}</p>}
        </details>
      )}
      {shortage && (
        <p className="bayCaution" role="alert">
          所选盘需要的 PCIe 通道超过背板容量。
        </p>
      )}
      {skipped > 0 && <p className="bayCaution">有 {skipped} 条记录不再匹配当前型号或盘位，已跳过。</p>}
      <p className="baySave">
        {picker.saved === false
          ? '浏览器未能保存，本次选择仅在当前页面有效。'
          : '仅保存在本机图鉴，不改动装机清单。'}
        每位限装一块，主机链路和供电需另核对。
      </p>
    </section>
  )
}
