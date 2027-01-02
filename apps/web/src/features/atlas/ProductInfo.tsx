import type { AtlasProfile, BoardProfile, SpecGroup, CardBracket } from '@partscope/fit/types'
import type { PartVisibility } from './PartVisibility.tsx'
import type { IndexedProduct, OpticalIndex, DieInfo } from '../../platform/products.ts'
import type { AtlasCase } from './case-profile.ts'
import type { AtlasShell } from './shell.ts'
import type { BayControl } from './BayPicker.tsx'
import { $t, msgText, getLocale } from '@partscope/i18n'
import './plate-picker.css'
import { specSheet } from '@partscope/fit/catalog-fields'
import { CaseEditionSelect, CaseProfilePicker } from './CaseProfile.tsx'
import { buildPath } from './case-profile.ts'
import { encode } from '@partscope/fit/selection'
import { withFans } from '@partscope/fit/fan-bank'
import { BayPicker } from './BayPicker.tsx'
import { demoForProduct } from '@partscope/fit/demos'
import { microscope, chipName, lensSummary } from '@partscope/renderer/microscopy'
import React from 'react'
import {
  Fan,
  PcCase,
  Share2,
  ChevronRight,
  ExternalLink,
  Info,
  LocateFixed,
  Layers3,
  Database,
  Cpu,
  PanelTop,
  Network,
  Microchip,
  Search,
} from 'lucide-react'
import { IconBtn } from './Stage.tsx'
import { CommunityCredit, FeedbackButton } from '../../shared/Feedback.tsx'
import { PencilLine } from 'lucide-react'
import { MaterialInsights } from './MaterialInsights.tsx'
import { PartEye } from './PartVisibility.tsx'
import { Vendor } from '../../branding/Vendor.tsx'
import brandSources from '../../../brand-sources.md?url&no-inline'
import './review-scope.css'
import './chassis.css'

interface InfoProps {
  p: IndexedProduct
  products?: IndexedProduct[]
  selected: number
  setSelected: (i: number) => void
  tab: number
  setTab: (i: number) => void
  partQuery: string
  setPartQuery: (q: string) => void
  share: () => void
  caseLayout?: AtlasCase | null
  chooseProfile?: (id: string) => void
  chooseEdition?: (id: string) => void
  shellLayout?: AtlasShell | null
  visibility?: PartVisibility
  finish?: string
  bayPicker?: BayControl | null
  plate?: string
  choosePlate?: (id: string) => void
  standalone?: boolean
  review?: IndexedProduct['verification']
  def?: AtlasProfile | BoardProfile
  variants?: IndexedProduct[]
  select?: (item: IndexedProduct, filter: string[] | null, part?: number) => void
  children?: React.ReactNode
}
function ReviewScope({ p }: { p: IndexedProduct }) {
  const check = p.modelReview
  if (!check) return null
  const { observed = 0, verified = 0, inferred = 0 } = check.grades
  return (
    <details className="reviewScope" key={p.id}>
      <summary>
        <span>
          <Layers3 size={15} />
          {msgText('atlas.reviewScope')}
        </span>
        <strong>
          {check.parts.toLocaleString(getLocale())} {msgText('atlas.parts')}
        </strong>
        <ChevronRight size={15} />
      </summary>
      <div>
        <p>{$t(check.highlight)}</p>
        <p>{$t(check.limit)}</p>
        <dl>
          {[
            [msgText('atlas.verifiedSpecifications'), verified],
            [msgText('atlas.visibleOnHardware'), observed],
            [msgText('atlas.inferredStructure'), inferred],
          ].map(([k, n]) => (
            <div key={k}>
              <dt>{$t(k)}</dt>
              <dd>{n}</dd>
            </div>
          ))}
        </dl>
      </div>
    </details>
  )
}
function EvidenceCard({ p }: { p: IndexedProduct }) {
  const a: OpticalIndex | undefined = microscope(p)
  const gaps = a?.receipt?.deviations || []
  const [showAll, expand] = React.useState(false)
  const dies = a?.dies ?? []
  const preview: DieInfo[] = lensSummary(dies),
    list = showAll ? dies : preview
  const noun = dies.every((d) => d.kind === 'architecture')
    ? msgText('atlas.architectureDiagram')
    : msgText('atlas.micrograph')
  return (
    <section className="evidenceCard">
      {list.map((d) => (
        <a className="microEntry" key={d.id} href={'#' + p.id + '/die/' + d.id}>
          <Microchip size={22} />
          <span>
            <small>
              {d.kind === 'package'
                ? d.architecture === false
                  ? msgText('atlas.packageCloseUp')
                  : msgText('atlas.packageAndArchitecture')
                : d.relationship === 'comparison'
                  ? msgText('atlas.sameGenerationReference')
                  : d.kind === 'architecture'
                    ? msgText('atlas.architectureRegions')
                    : msgText('atlas.dieMicrograph')}
            </small>
            <strong>{$t(chipName(p, d))}</strong>
            <em>{$t(d.subtitle)}</em>
          </span>
          <ChevronRight size={18} />
        </a>
      ))}
      {dies.length > preview.length && (
        <button
          type="button"
          className="lensListToggle"
          aria-expanded={showAll}
          onClick={() => expand(!showAll)}
        >
          {showAll
            ? msgText('phrases.collapse', noun)
            : msgText('phrases.showMoreLinks', dies.length - preview.length, noun)}
          <ChevronRight size={15} />
        </button>
      )}
      {import.meta.env.MODE === 'studio' && p.assembly && !p.scene && !p.scripted && (
        <a className="proofEntry" href={'#workshop/' + p.id + '/model/proof'}>
          <LocateFixed size={15} />
          {msgText('atlas.comparePhysicalLocationsAndAssemblyRecords')}
          <ChevronRight size={15} />
        </a>
      )}
      {gaps[0] && (
        <p className="proofWarning">
          {$t(gaps[0].note)}
          <strong>
            {' '}
            {msgText('atlas.deviation')} {$t(gaps[0].overlap)} mm
          </strong>
        </p>
      )}
    </section>
  )
}
export function ProductInfo({
  caseLayout,
  chooseProfile,
  chooseEdition,
  shellLayout,
  visibility,
  finish,
  products = [],
  bayPicker,
  plate,
  choosePlate,
  p,
  selected,
  setSelected,
  tab,
  setTab,
  partQuery,
  setPartQuery,
  share,
  review,
  def,
  standalone = false,
  variants,
  select,
  children,
}: InfoProps) {
  const needle = partQuery.trim().toLowerCase()
  const layout = caseLayout || shellLayout
  const matches =
    tab === 1
      ? p.parts.flatMap((row, i) =>
          layout?.blocked(i)
            ? []
            : !needle ||
                row.some(
                  (v) =>
                    typeof v === 'string' &&
                    (v.toLowerCase().includes(needle) || $t(v).toLowerCase().includes(needle)),
                )
              ? [i]
              : [],
        )
      : []
  const chassis = caseLayout?.spec || p.chassis
  const sourceSpecs = layout
    ? p.specs
        .map(([title, rows]): SpecGroup => [
          title,
          rows.filter(([, , part]) => part == null || !layout.blocked(part)),
        ])
        .filter(([, rows]) => rows.length)
    : p.specs
  const sheet = specSheet(p, caseLayout?.spec || p.rig?.info || p.chassis, sourceSpecs)
  const specs: SpecGroup[] = sheet.entries.length
    ? [[msgText('phrases.standardSpecs'), sheet.entries], ...sheet.rest]
    : sourceSpecs
  const brackets: Record<string, CardBracket> | undefined = p.rig?.info?.brackets
  const profile = p.rig?.info?.profile
  const demo = React.useMemo(
    () => !standalone && !p.draft && !p.trial && demoForProduct(products, p.id),
    [standalone, products, p.id, p.draft, p.trial],
  )
  return (
    <section className="inspector" aria-label={msgText('atlas.componentDetails')}>
      <div className="headInfo">
        <div className="brandRow">
          <Vendor p={p} />
          {p.draft && <strong className="reviewFlag">{msgText('atlas.trialFitAwaitingReview')}</strong>}
          {!standalone && !p.draft && !p.trial && (
            <FeedbackButton className="fbCorrect" entry={{ kind: 'fix' }}>
              <PencilLine aria-hidden="true" />
              {msgText('shell.correctShort')}
            </FeedbackButton>
          )}
          <IconBtn title={msgText('atlas.copyShareLink')} onClick={share}>
            <Share2 />
          </IconBtn>
        </div>
        <h1>
          {$t(p.name)
            .split(' ')
            .map((word, i) => (
              <React.Fragment key={i}>
                <span>{word}</span>{' '}
              </React.Fragment>
            ))}
        </h1>
        <div className="tags">
          {!standalone && p._bundle?.scope === 'public' && !p.trial && !p.draft && (
            <CommunityCredit id={p.id} />
          )}
          {p.tags.map((t) => (
            <span key={t}>{$t(t)}</span>
          ))}
        </div>
      </div>
      <div className="tabs">
        {[msgText('shell.specifications2'), msgText('atlas.partGroups'), msgText('atlas.dataSources')].map(
          (t, i) => (
            <button
              key={i}
              aria-pressed={tab === i}
              onClick={() => {
                setTab(i)
                document.querySelector('.tabbody')?.scrollTo(0, 0)
              }}
            >
              {$t(t)}
            </button>
          ),
        )}
      </div>
      <div className="tabbody">
        {tab === 0 && (
          <>
            {caseLayout?.edition && <CaseEditionSelect profile={caseLayout} choose={chooseEdition} />}
            {caseLayout && chooseProfile && <CaseProfilePicker profile={caseLayout} choose={chooseProfile} />}
            {shellLayout && (
              <div className="shellInfo" aria-live="polite">
                <div>
                  <strong>
                    {shellLayout.bare
                      ? msgText('atlas.lengthWithoutShell')
                      : msgText('atlas.lengthWithShell')}
                  </strong>
                  <b>{shellLayout.currentLength.toFixed(2)} mm</b>
                </div>
                <p>
                  {shellLayout.bare ? msgText('builder.stock') : msgText('atlas.withoutShell')}{' '}
                  {(shellLayout.bare ? shellLayout.stockLength : shellLayout.length).toFixed(2)} mm ·{' '}
                  {$t(shellLayout.note || msgText('atlas.checkCoolingAndSupportHardwareBeforeOperating'))}
                </p>
              </div>
            )}
            {bayPicker && <BayPicker picker={bayPicker} />}
            {brackets && choosePlate && (
              <div className="platePicker">
                <div className="plateTitle">
                  <strong>{msgText('atlas.pcieBracket')}</strong>
                  <span>{msgText('atlas.tryInAtlas')}</span>
                </div>
                <div role="group" aria-label={msgText('atlas.bracketHeight')}>
                  {(profile && brackets[profile] ? ['original', 'low', 'full'] : ['low', 'full']).map(
                    (choice) => {
                      const key = choice === 'original' ? profile : choice
                      const b = choice === 'original' || !key ? null : brackets[key]
                      if (!b && profile !== key) return null
                      return (
                        <button
                          key={choice}
                          aria-pressed={plate === choice}
                          onClick={() => choosePlate(choice)}
                        >
                          <svg
                            viewBox="0 0 22 32"
                            width="19"
                            height="29"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.45"
                            aria-hidden="true"
                          >
                            <path
                              d={
                                key === 'low'
                                  ? 'M5 11h12v16h-2v3H7v-3H5z M3 11v-2h16v2'
                                  : 'M5 5h12v22h-2v3H7v-3H5z M3 5V3h16v2 M8 9h6v3H8z'
                              }
                            />
                            <path d="M8 15h6v3H8z M8 21h6v3H8z" />
                          </svg>
                          <span>
                            {key === 'low' ? msgText('atlas.lowProfile') : msgText('atlas.fullHeight')}
                            <small>
                              {b?.evidenceKind === 'design'
                                ? msgText('atlas.design')
                                : b
                                  ? msgText('atlas.replacement')
                                  : msgText('atlas.stock')}
                            </small>
                          </span>
                        </button>
                      )
                    },
                  )}
                </div>
                <p>
                  {$t(
                    (plate && brackets[plate]?.detail) || msgText('atlas.theBuilderSelectsABracketToMatch'),
                  )}
                </p>
              </div>
            )}
            {demo && (
              <a className="caseEntry caseDemo" href={'#build/demo/' + demo.demo}>
                <PcCase size={23} />
                <span>
                  <strong>
                    {$t(demo.name)} {msgText('atlas.exampleBuild')}
                  </strong>
                  <small>{$t(demo.label)}</small>
                </span>
                <ChevronRight size={16} />
              </a>
            )}
            {p.chassis && !p.draft && !p.trial && (
              <a className="caseEntry" href={buildPath('case', p.id, finish, caseLayout)}>
                <PcCase size={23} />
                <span>
                  <strong>{msgText('atlas.tryACompleteBuild')}</strong>
                  <small>
                    {chassis?.layout === 'bkb'
                      ? msgText('atlas.directGpuMountOnTheBackOf')
                      : chassis?.layout === 'direct'
                        ? msgText('builder.directGpuMount')
                        : msgText('atlas.gpuRiser')}{' '}
                    {msgText('atlas.checkSidePanelAndFanClearance')}
                  </small>
                </span>
                <ChevronRight size={16} />
              </a>
            )}
            {!standalone &&
              !p.draft &&
              !p.trial &&
              p.rig?.info?.fanKits
                ?.filter((kit) =>
                  kit.items.every((o) => products.some((x) => x.id === o.id && !x.draft && !x.trial)),
                )
                .map((kit) => (
                  <a
                    className="caseEntry"
                    key={kit.id}
                    href={encode(
                      withFans(
                        {
                          chassis: p.id,
                          ...(caseLayout
                            ? { caseProfile: caseLayout.active.id, caseEdition: caseLayout.edition?.id }
                            : {}),
                          ...(finish && finish !== p.rig?.finishes?.default
                            ? { finishes: { chassis: finish } }
                            : {}),
                        },
                        kit.items,
                      ),
                    )}
                  >
                    <Fan size={23} />
                    <span>
                      <strong>{$t(kit.label)}</strong>
                      <small>
                        {msgText('atlas.previewTheIncluded')} {kit.items.length}{' '}
                        {msgText('atlas.fansInTheBuilderEachCanBe')}
                      </small>
                    </span>
                    <ChevronRight size={16} />
                  </a>
                ))}
            <ReviewScope p={p} />
            {((p.assembly && !p.scene && (!p.scripted || !!p.assembly.dies?.length)) || p.optics) && (
              <EvidenceCard key={p.id} p={p} />
            )}
            {p.scopeNote && (
              <div className="note">
                <Info />
                <p>{$t(p.scopeNote)}</p>
              </div>
            )}
            {!p.assembly && <MaterialInsights {...{ p, selected, setSelected, variants, select }} />}
            {!!sheet.entries.length && (
              <div className="specLegend">
                <span className="requiredDot" />
                {msgText('phrases.requiredField')}
                <span>—</span>
                {msgText('phrases.notProvided')}
              </div>
            )}
            {specs.map(([title, rows], i) => (
              <section className="specs" data-standard={i === 0 && !!sheet.entries.length} key={i + title}>
                <h2>
                  {[<Cpu />, <Network />, <PanelTop />][i]}
                  {shellLayout?.bare && i === 0 ? msgText('atlas.stockSpecifications') + ' · ' : ''}
                  {$t(title)}
                </h2>
                {rows.map(([field, value, part]) => {
                  const required = i === 0 && sheet.fields.find((f) => f.label === field)?.required
                  const inside = (
                    <>
                      <span>
                        {required && (
                          <i
                            className="requiredDot"
                            title={msgText('phrases.requiredField')}
                            aria-label={msgText('phrases.requiredField')}
                          />
                        )}
                        {$t(field)}
                      </span>
                      <strong>{$t(value)}</strong>
                    </>
                  )
                  const partName = part != null ? p.parts[part]?.[0] : undefined
                  return part != null && Number.isInteger(part) && partName ? (
                    <button
                      key={field + value}
                      title={msgText('phrases.locate2', partName)}
                      className={'row ' + (selected === part ? 'on' : '')}
                      onClick={() => {
                        setSelected(selected === part ? -1 : part)
                        if (innerWidth < 881) document.querySelector('.workspace')?.scrollTo(0, 0)
                      }}
                    >
                      {$t(inside)}
                    </button>
                  ) : (
                    <div className="row" key={field + value}>
                      {$t(inside)}
                    </div>
                  )
                })}
              </section>
            ))}
            <div className="note">
              <Info />
              <p>{$t(p.note)}</p>
            </div>
          </>
        )}
        {tab === 1 && (
          <section className="partlist">
            <div className="parthead">
              <h2>
                <LocateFixed />
                {msgText('atlas.locatePart')} <small>{layout?.count ?? p.parts.length}</small>
              </h2>
              {(def || p.parts.length > 10) && (
                <div className="input">
                  <Search />
                  <input
                    type="search"
                    aria-label={msgText('atlas.findAPartOrPin')}
                    value={partQuery}
                    placeholder={msgText('atlas.findAPartOrPin')}
                    onChange={(e) => setPartQuery(e.target.value)}
                  />
                </div>
              )}
            </div>
            {!matches.length && <p className="note">{msgText('atlas.noMatchesTryUsbOrFan')}</p>}
            {matches.map((i) => {
              const [name = '', title, desc] = p.parts[i] ?? [],
                hidden = visibility?.isHidden(i)
              const alias =
                (def || p.targets) &&
                title &&
                title !== name &&
                !name.includes(title) &&
                $t(title) !== $t(name)
              return (
                <div className="partRow" data-hidden={hidden} key={i}>
                  <button
                    className={'partLocate' + (i === selected ? ' on' : '')}
                    aria-pressed={i === selected}
                    title={hidden ? msgText('atlas.showAndFocus') : undefined}
                    onClick={() => {
                      if (hidden) visibility?.toggle(i)
                      setSelected(i === selected ? -1 : i)
                      if (innerWidth < 881) document.querySelector('.workspace')?.scrollTo(0, 0)
                    }}
                  >
                    <span>
                      <LocateFixed />
                      <span className="partRowName">
                        {$t(name)}
                        {alias && <small className="alias">{$t(title)}</small>}
                      </span>
                      <ChevronRight />
                    </span>
                    {selected === i && <p>{$t(desc)}</p>}
                  </button>
                  <PartEye visibility={visibility} index={i} />
                </div>
              )
            })}
            <small>{msgText('atlas.checkTheManufacturerSManualForConnector')}</small>
          </section>
        )}
        {tab === 2 && (
          <section className="sources">
            <h2>
              <Database />
              {msgText('atlas.specificationSource')}
            </h2>
            {p.release?.type === 'photo-catalogue' && (
              <div className="atlas-proof">
                <strong>
                  {msgText('atlas.photoReconstructionR')}
                  {$t(p.release.revision)}
                </strong>
                <p>
                  {msgText('atlas.independentComparison')} {$t(p.release.references)}{' '}
                  {msgText('atlas.referenceImagesAnd')} {$t(p.release.screens)}{' '}
                  {msgText('atlas.hardwareViewsUsing')} {$t(p.release.models)} {msgText('atlas.sharedModels')}
                </p>
                <p>{$t(p.scopeNote)}</p>
                <p>{msgText('atlas.theShapeAndExplodedViewIllustrateThe')}</p>
              </div>
            )}
            <a href={p.url} target="_blank" rel="noopener noreferrer">
              {p.sourceLabel ? $t(p.sourceLabel) : msgText('phrases.manufacturerSpecs', p.brand)}
              <ExternalLink />
            </a>
            {!standalone && p._bundle?.source && (
              <a href={p._bundle.source} download={p.id + '-sources.json'}>
                {msgText('atlas.downloadSourcesForThisVersion')}
              </a>
            )}
            {!standalone && (
              <a href={brandSources} download={msgText('atlas.partscopeBrandCreditsMd')}>
                {msgText('atlas.downloadBrandCredits')}
              </a>
            )}
            <a
              href={standalone ? './THIRD_PARTY.txt' : window.PS_ASSETS?.notice || './NOTICE.txt'}
              download="PartScope-NOTICE.txt"
            >
              {msgText('atlas.studioLightingAndOpenSourceLicenses')}
            </a>
            {p._bundle?.notice && (
              <a href={p._bundle.notice} download={p.id + '-NOTICE.txt'}>
                {msgText('atlas.componentAndPackageCredits')}
              </a>
            )}
            {def?.references?.map(([s, url]) => (
              <a key={s} href={url} target="_blank" rel="noreferrer">
                {$t(s)}
                <ExternalLink />
              </a>
            ))}
            <p>{$t(p.note)}</p>
            <h2>
              <Layers3 />
              {msgText('atlas.modelAndAnnotations')}
            </h2>
            {p.evidence?.map(([label, href, usage]) => (
              <React.Fragment key={href}>
                <a href={href} target="_blank" rel="noreferrer">
                  {$t(label)}
                  <ExternalLink />
                </a>
                {usage && <p>{$t(usage)}</p>}
              </React.Fragment>
            ))}
            {def &&
              'evidence' in def &&
              def.evidence?.map(([s, url]) => (
                <a key={s} href={url} target="_blank" rel="noreferrer">
                  {$t(s)}
                  <ExternalLink />
                </a>
              ))}
            {(p.type === 0 || p.id === 'gpu') && (
              <a
                href={
                  p.id === 'gig'
                    ? 'https://c1.neweggimages.com/ProductImageCompressAll1280/13-145-514-02.jpg'
                    : p.url?.replace('/us/', '/').replace('spec/', '')
                }
                target="_blank"
                rel="noreferrer"
              >
                {msgText('atlas.productImage')} {$t(p.id === 'gig' ? 'Newegg' : p.brand)}
                <ExternalLink />
              </a>
            )}
            {p.assembly ? (
              <>
                <h2>{msgText('atlas.unverifiedDetails')}</h2>
                {p.assembly.missing?.map((v) => (
                  <p key={v.name}>
                    <strong>{$t(v.name)}</strong>　{$t(v.reason)}
                  </p>
                ))}
              </>
            ) : (
              <p>
                {p.type === 0
                  ? msgText('atlas.regionsInProductPhotosAreMappedTo')
                  : msgText('atlas.partsAreBasedOnPublishedDimensionsAnd')}
                {def ? msgText('atlas.onboardPortsFollowManualLayoutsAndPinouts') : $t('')}
                {msgText('atlas.theHardwareHasNotBeenMeasuredDirectly')}
              </p>
            )}
            {p.assembly ? (
              <p>
                {p.scripted || !p.assembly.hash
                  ? msgText('atlas.release')
                  : msgText('atlas.assemblyFingerprint')}
                　{$t((p.assembly.hash || p._bundle.version).slice(0, 16))}
              </p>
            ) : review ? (
              <>
                <h2>
                  <Microchip />
                  {msgText('atlas.aiAssistedExtraction')}
                </h2>
                <p>
                  {$t(review.retrieved.slice(0, 10))} {msgText('atlas.collectedGpt63AstraExtracted')}{' '}
                  {review.details.length} {msgText('atlas.itemsFromOfficialSpecificationsAndCheckedThem')}
                </p>
                {review.details.map((d) => (
                  <details key={d.label}>
                    <summary>{$t(d.label)}</summary>
                    <p>{$t(d.value)}</p>
                  </details>
                ))}
                <p>
                  {msgText('atlas.snapshotFingerprint')}　{$t(review.sourceHash.slice(0, 16))}
                </p>
              </>
            ) : (
              <p>{msgText('atlas.thisSampleHasNoLinkedMeasurementsOr')}</p>
            )}
          </section>
        )}
      </div>
      {children}
    </section>
  )
}
