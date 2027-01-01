import type { InventoryRow } from '@partscope/fit/types'
import type { IndexedProduct } from '../../platform/products.ts'
import { $t, msgText } from '@partscope/i18n'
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
import { asset } from '../../platform/preview.ts'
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
} from './bay-picker.ts'
import './bay-picker.css'

// Keep the loaded units stable across camera movement and tray focus changes.
// The platform can replace its catalog in place when a package is installed.
type Request = 'tray' | 'trays'
interface BayState {
  id: string
  visit: object
  items: unknown[]
  focusRevision: number
  viewRevision: number
  viewRequest: Request | null
  active?: string
  previous?: import('./bay-picker.ts').BayItem[] | null
  saved?: boolean
}
export type BayControl = NonNullable<ReturnType<typeof useBayPicker>>
export function useBayPicker(p: IndexedProduct, products: IndexedProduct[] = []) {
  const changes = isBay(p)
    ? products
        .filter((x) => category[x.type] === 'drive')
        .map((x) => x.id + '@' + x._bundle?.version)
        .join('|')
    : ''
  const catalog = useMemo(() => bayCatalog(p, products), [p, products, changes])
  const id = catalog?.id
  // A new visit restores the disks only. Never replay the last camera command.
  const initial = useMemo<BayState | null>(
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
  const [draft, set] = useState<BayState | null>(null)
  const state = draft?.visit === initial?.visit ? draft : initial
  const units = useMemo(() => installedBay(catalog, state?.items), [catalog, state?.items])
  const request = useCallback(
    (viewRequest: Request, patch: Partial<BayState> = {}, focused = false) => {
      if (!initial) return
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
    (id: string) => {
      const seat = locateTray(catalog, id)
      if (!seat) return false
      request('tray', { active: seat.key }, true)
      return true
    },
    [catalog, request],
  )
  return useMemo(() => {
    if (!catalog || !state) return null
    const target = locateTray(catalog, state.active) || catalog.seats[0]
    if (!target) return null
    const mounted = units.find((u) => u.key === target.key)
    const open = mounted ? openFor(catalog, units, mounted.row.id) : []
    const commit = (type: string, drive?: string) => {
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

function DiskOption({
  row,
  mounted,
  commit,
  locate,
}: {
  row: InventoryRow<'drive'>
  mounted: BayControl['mounted']
  commit: BayControl['commit']
  locate: () => void
}) {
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
      aria-description={$t(description + (row.product ? '' : msgText('atlas.noModelSuffix')))}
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
        {!row.product && <em>{msgText('atlas.dimensionsOnlyNo3dModel2')}</em>}
      </span>
      <span className="bayChoose">
        {selected && <Check size={13} />}
        {$t(label)}
      </span>
    </button>
  )
}

export function BayPicker({ picker }: { picker?: BayControl | null }) {
  if (!picker) return null
  const { seats, units, target, active, focus, mounted, commit, open, canUndo, skipped, banks } = picker
  const { seat, compatible, excluded } = target
  const { card } = picker
  const single = card && seats.length === 1
  const title = card ? '硬盘试装' : '托盘试装'
  const usage = banks.find((b) => b.bank === seat.bank?.id)
  const height = seat.heights?.length ? seat.heights.join(' / ') + ' mm' : '限高 ' + seat.maxHeight + ' mm'
  const limits = seat.m2
    ? ['M.2 ' + seat.formats.join(' / '), seat.m2.sata ? 'PCIe / SATA' : 'PCIe', seat.m2.noSink && '裸盘']
        .filter(Boolean)
        .join(' · ')
    : card
      ? seat.formats
          .map((form) => {
            const allowed = seat.tray?.heightsByForm?.[form]
            return (
              form +
              (allowed?.length ? ' ' + allowed.join(' / ') + ' mm' : seat.maxHeight ? ' ' + height : '')
            )
          })
          .join(' · ')
      : [...new Set([bayLabel(seat), ...(seat.bus || [])]), height].join(' · ')
  const note = mounted?.tray.note ?? seat.tray?.note
  const shortage = banks.some((b) => b.shortage)
  const overview = (event: React.MouseEvent<HTMLButtonElement>) => {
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
          {msgText('builder.installed')} {units.length} {msgText('atlas.empty')} {seats.length - units.length}
        </span>
        <button
          type="button"
          className="bayOverview"
          title={
            card
              ? msgText('fit.viewTheExpansionCardAndInstalledDrives')
              : msgText('atlas.showAllTraysAndInstalledDrivesIn')
          }
          onClick={overview}
        >
          <LayoutGrid size={14} />
          {units.length
            ? msgText('atlas.viewDrives')
            : card
              ? msgText('fit.viewBays')
              : msgText('atlas.allTrays')}
        </button>
      </header>
      {!single && (
        <div
          className="bayTrays"
          role="group"
          aria-label={card ? msgText('fit.selectADriveBay') : msgText('atlas.selectTray')}
          style={{ '--bay-cols': Math.min(seats.length, 8) }}
        >
          {seats.map(({ key, seat, index }) => {
            const drive = units.find((u) => u.key === key)?.row
            const desc =
              seat.label +
              ' · ' +
              (drive ? msgText('phrases.installed', drive.name) : msgText('builder.empty'))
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
          title={card ? msgText('fit.focusOnTheSelectedDriveBay') : msgText('atlas.focusOnSelectedTray')}
          aria-label={msgText('phrases.locate', seat.label)}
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
            {msgText('atlas.remove')}
          </button>
        ) : (
          <span>{msgText('builder.empty')}</span>
        )}
      </div>
      <div className="bayInterface">{$t(limits)}</div>
      {card && mounted && (
        <p className="bayStatus" role="status">
          {msgText('fit.thisBayIsOccupiedChoosingAnotherDrive')}
        </p>
      )}
      {compatible.length > 0 ? (
        <div className="bayDisks" role="group" aria-label={msgText('phrases.selectADriveFor', seat.label)}>
          {compatible.map((row) => (
            <DiskOption key={row.id} {...{ row, mounted, commit }} locate={() => focus(active)} />
          ))}
        </div>
      ) : (
        <p className="bayCaution">
          {card ? msgText('fit.noDrivesInTheLibraryFitThis') : msgText('atlas.noDrivesInTheLibraryFitThis')}
        </p>
      )}
      {card && note && (
        <p className={mounted ? 'bayCaution' : 'bayStatus'} aria-live="polite">
          {$t(note)}
          {mounted &&
            seat.tray &&
            'noteByForm' in seat.tray &&
            seat.tray.noteByForm?.[mounted.row.info.form] && (
              <span> {msgText('fit.theClearanceAppliesOnlyToTheModel')}</span>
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
              title={msgText('phrases.fillEmptyBaysWithKeepInstalledDrives', mounted.row.name)}
            >
              <Layers size={15} />
              {open.length
                ? msgText('phrases.fillEmptyBays', open.length)
                : units.length === seats.length
                  ? msgText('atlas.allTraysFull')
                  : msgText('atlas.noOtherEmptyTrayFitsThisDrive')}
            </button>
          )}
          <button
            type="button"
            aria-label={msgText('atlas.undoLastChange')}
            title={msgText('atlas.undoLastChange')}
            disabled={!canUndo}
            onClick={() => commit('undo')}
          >
            <Undo2 size={15} />
            {msgText('shell.undo')}
          </button>
          <button
            type="button"
            aria-label={card ? msgText('fit.emptyDriveBays') : msgText('atlas.emptyAllTrays')}
            disabled={!units.length && !skipped}
            onClick={() => commit('clear')}
          >
            <Trash2 size={13} />
            {msgText('atlas.clear')}
          </button>
        </div>
      )}
      {excluded.length > 0 && (
        <details className="bayExcluded">
          <summary>
            {msgText('atlas.doesnTFit')} {excluded.length} {msgText('builder.models')}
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
            {msgText('atlas.backplaneAndInstallation')}
            <ChevronDown size={14} />
          </summary>
          <p>{$t(seat.bank.label)}</p>
          {usage && usage.lanes > 0 && (
            <p>
              {msgText(
                'phrases.drivesSelectedPcieLanesRequired2',
                usage.drives.length,
                usage.lanes,
                Number.isFinite(usage.max) ? msgText('phrases.backplane', usage.max) : $t(''),
              )}
            </p>
          )}
          {seat.tray?.note && <p>{$t(seat.tray?.note)}</p>}
        </details>
      )}
      {shortage && (
        <p className="bayCaution" role="alert">
          {msgText('atlas.theseDrivesNeedMorePcieLanesThan')}
        </p>
      )}
      {skipped > 0 && (
        <p className="bayCaution">
          {msgText('builder.found')} {$t(skipped)} {msgText('atlas.savedEntriesSkippedBecauseTheModelOr')}
        </p>
      )}
      <p className="baySave">
        {picker.saved === false
          ? msgText('atlas.browserStorageIsUnavailableYourChangesWill')
          : msgText('atlas.savedInThisBrowserSAtlasYour')}{' '}
        {msgText('atlas.oneDrivePerBayCheckTheHost')}
      </p>
    </section>
  )
}
