import { $t } from '@partscope/i18n'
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
      // On a card the socket close-up can be only a few millimetres wide.
      // Show the whole mounting area on a swap. Focus remains an explicit command.
      const detail = !catalog.card && (type === 'insert' || type === 'remove')
      request(detail ? 'tray' : 'trays', {
        active: target.key,
        items,
        saved,
        previous: type === 'undo' ? null : bayItems(units),
      })
    }
    return {
      id: catalog.id,
      card: catalog.card,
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

function DiskOption({ row, mounted, commit, locate }) {
  const selected = mounted?.row.id === row.id
  const label = selected ? '已装' : mounted ? '替换' : '装入'
  const dimensions = row.info.format || (row.info.height ? row.info.height + ' mm' : '')
  const description = [row.info.form, dimensions].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      className="bayDisk"
      data-bay-drive={row.id}
      aria-pressed={selected}
      aria-label={$t(label + ' ' + row.brand + ' ' + row.name)}
      aria-description={$t(
        description + (row.product ? '' : ' · 尺寸参考，无实体模型'),
      )}
      onClick={() => {
        if (selected) locate()
        else commit('insert', row.id)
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
          {$t(row.brand)} · {$t(description)}
        </small>
        <strong>{$t(row.name)}</strong>
        {!row.product && <em>{$t('尺寸参考，无实体模型')}</em>}
      </span>
      <span className="bayChoose">
        {selected && <Check size={13} />}
        {$t(label)}
      </span>
    </button>
  )
}

export function BayPicker({ picker }) {
  if (!picker) return null
  const { seats, units, target, active, focus, mounted, commit, open, canUndo, skipped, banks } = picker
  const { seat, compatible, excluded } = target
  const { card } = picker
  const single = card && seats.length === 1
  const title = card ? '硬盘试装' : '托盘试装'
  const usage = banks.find((b) => b.bank === seat.bank?.id)
  const height = seat.heights?.length ? seat.heights.join(' / ') + ' mm' : '限高 ' + seat.maxHeight + ' mm'
  const limits = seat.m2 ? ['M.2 ' + seat.formats.join(' / '), seat.m2.sata ? 'PCIe / SATA' : 'PCIe', seat.m2.noSink && '裸盘'].filter(Boolean).join(' · ') : card
    ? seat.formats
        .map((form) => {
          const allowed = seat.tray.heightsByForm?.[form]
          return (
            form + (allowed?.length ? ' ' + allowed.join(' / ') + ' mm' : seat.maxHeight ? ' ' + height : '')
          )
        })
        .join(' · ')
    : [...new Set([bayLabel(seat), ...seat.bus]), height].join(' · ')
  const note = mounted?.tray.note ?? seat.tray.note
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
    <section
      className="bayPicker"
      aria-label={$t(title)}
      data-bay-picker={picker.id}
      data-card={card || undefined}
    >
      <header>
        <h2>{$t(title)}</h2>
        <span role="status">
          {$t('已装')} {units.length} {$t('· 空位')} {seats.length - units.length}
        </span>
        <button
          type="button"
          className="bayOverview"
          title={$t(card ? '查看扩展卡和已装硬盘' : '单独查看全部托盘和已装硬盘')}
          onClick={overview}
        >
          <LayoutGrid size={14} />
          {$t(units.length ? '查看装盘' : card ? '查看盘位' : '看全部托盘')}
        </button>
      </header>
      {!single && (
        <div
          className="bayTrays"
          role="group"
          aria-label={$t(card ? '选择盘位' : '选择托盘')}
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
                title={$t(desc)}
                aria-label={$t(desc)}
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
      )}
      <div className="bayTarget">
        <button
          type="button"
          title={$t(card ? '定位所选盘位' : '定位所选托盘')}
          aria-label={$t('定位 ' + seat.label)}
          data-bay-tray={single ? active : undefined}
          data-loaded={single ? !!mounted : undefined}
          onClick={() => focus(active)}
        >
          <LocateFixed size={14} />
          {$t(seat.label)}
        </button>
        {mounted ? (
          <button type="button" onClick={() => commit('remove')}>
            <Minus size={13} />
            {$t('取出')}
          </button>
        ) : (
          <span>{$t('空位')}</span>
        )}
      </div>
      <div className="bayInterface">{$t(limits)}</div>
      {card && mounted && (
        <p className="bayStatus" role="status">
          {$t('此位已占用，选择其他硬盘会替换当前盘。')}
        </p>
      )}
      {compatible.length > 0 ? (
        <div className="bayDisks" role="group" aria-label={$t('为' + seat.label + '选择硬盘')}>
          {compatible.map((row) => (
            <DiskOption key={row.id} {...{ row, mounted, commit }} locate={() => focus(active)} />
          ))}
        </div>
      ) : (
        <p className="bayCaution">
          {$t(card ? '库内暂时没有适配此盘位的硬盘。' : '库内暂时没有适配此托盘的盘。')}
        </p>
      )}
      {card && note && (
        <p className={mounted ? 'bayCaution' : 'bayStatus'} aria-live="polite">
          {$t(note)}
          {mounted && seat.tray.noteByForm?.[mounted.row.info.form] && (
            <span> {$t('所列净空仅适用于说明中的型号，其他型号需另行核对。')}</span>
          )}
        </p>
      )}
      {(units.length > 0 || canUndo || skipped > 0) && (
        <div className="bayActions">
          {mounted && !single && (
            <button
              type="button"
              className="bayFill"
              disabled={!open.length}
              onClick={() => commit('fill')}
              title={$t('仅在可用空位装入 ' + mounted.row.name + '，保留其他硬盘')}
            >
              <Layers size={15} />
              {$t(
                open.length
                  ? '填满空位 · ' + open.length + ' 个'
                  : units.length === seats.length
                    ? '托盘已满'
                    : '其余空位不适用此盘',
              )}
            </button>
          )}
          <button
            type="button"
            aria-label={$t('撤销上次试装')}
            title={$t('撤销上次试装')}
            disabled={!canUndo}
            onClick={() => commit('undo')}
          >
            <Undo2 size={15} />
            {$t('撤销')}
          </button>
          <button
            type="button"
            aria-label={$t(card ? '清空盘位' : '清空托盘')}
            disabled={!units.length && !skipped}
            onClick={() => commit('clear')}
          >
            <Trash2 size={13} />
            {$t('清空')}
          </button>
        </div>
      )}
      {excluded.length > 0 && (
        <details className="bayExcluded">
          <summary>
            {$t('不适配此位 ·')} {excluded.length} {$t('款')}
            <ChevronDown size={14} />
          </summary>
          {excluded.map(({ row, reason }) => (
            <div key={row.id} data-bay-excluded={row.id}>
              <span>
                {$t(row.brand)} · {$t(row.name)}
              </span>
              <small>{$t(reason)}</small>
            </div>
          ))}
        </details>
      )}
      {seat.bank && (
        <details className="bayBus">
          <summary>
            {$t('背板与安装要求')}
            <ChevronDown size={14} />
          </summary>
          <p>{$t(seat.bank.label)}</p>
          {usage?.lanes > 0 && (
            <p>
              {$t(
                '已选 ' +
                  usage.drives.length +
                  ' 盘，目标 PCIe ×' +
                  usage.lanes +
                  (Number.isFinite(usage.max) ? '，背板 ×' + usage.max : '') +
                  '。',
              )}
            </p>
          )}
          {seat.tray.note && <p>{$t(seat.tray.note)}</p>}
        </details>
      )}
      {shortage && (
        <p className="bayCaution" role="alert">
          {$t('所选盘需要的 PCIe 通道超过背板容量。')}
        </p>
      )}
      {skipped > 0 && (
        <p className="bayCaution">
          {$t('有')} {$t(skipped)} {$t('条记录不再匹配当前型号或盘位，已跳过。')}
        </p>
      )}
      <p className="baySave">
        {$t(
          picker.saved === false
            ? '浏览器未能保存，本次选择仅在当前页面有效。'
            : '仅保存在本机图鉴，不改动装机清单。',
        )}{' '}
        {$t('每位限装一块，主机链路和供电需另核对。')}
      </p>
    </section>
  )
}
