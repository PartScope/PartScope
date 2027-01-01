import { $t, msgText } from '@partscope/i18n'
import { CoverSource } from './covers'
import React, { useEffect, useState, useLayoutEffect, useRef } from 'react'
import { Visibility } from './visibility'
import { createPortal } from 'react-dom'
import { Workshop, Failure } from './Workspace'
import { Spinner } from './common'
import { errorMessage, boot } from './api'
import app from './app.css?inline'
import canvas from './canvas.css?inline'
import editors from './editors.css?inline'
import narrow from './narrow.css?inline'
import stock from './stock.css?inline'
import crew from './crew.css?inline'
import chat from './chat.css?inline'
import seats from './seats.css?inline'
import inspection from './inspection.css?inline'
import checkpoints from './checkpoint.css?inline'
import steps from './crew-steps.css?inline'
import skillDesk from './skill-desk.css?inline'
import structure from './crew-structure.css?inline'
import workbench from './workbench.css?inline'
const css =
  [
    app,
    canvas,
    editors,
    narrow,
    stock,
    crew,
    chat,
    inspection,
    seats,
    checkpoints,
    steps,
    structure,
    skillDesk,
    workbench,
  ]
    .join('\n')
    .replaceAll(':root', ':host')
    .replaceAll('100dvh', '100%') +
  ':host{display:block;height:100%;width:100%;overflow:hidden;background:var(--bg);text-align:left;isolation:isolate;contain:layout paint}'
export default function Embedded({
  active = true,
  queueProject,
  products,
  revision,
}: React.ComponentProps<typeof CoverSource> & { active?: boolean; queueProject?: React.RefObject<string> }) {
  const el = useRef<HTMLDivElement>(null)
  const [shadow, attach] = useState<ShadowRoot | null>(null),
    [base, init] = useState<Awaited<ReturnType<typeof boot>>>(),
    [fault, error] = useState('')
  useLayoutEffect(() => {
    const host = el.current
    if (!host) return
    if (!getComputedStyle(host).getPropertyValue('--page')) host.classList.add('workshop-defaults')
    attach(host.shadowRoot || host.attachShadow({ mode: 'open' }))
  }, [])
  const connect = () => {
    error('')
    boot()
      .then(init)
      .catch((e: unknown) => error(errorMessage(e)))
  }
  useEffect(() => {
    connect()
  }, [])
  return (
    <div className="ps-native" ref={el}>
      {$t(
        shadow &&
          createPortal(
            <>
              <style>{css}</style>
              <Failure>
                {base ? (
                  <Visibility.Provider value={active}>
                    <CoverSource products={products} revision={revision}>
                      <Workshop base={base} queueProject={queueProject} />
                    </CoverSource>
                  </Visibility.Provider>
                ) : (
                  <div className="fatal">
                    {fault ? (
                      <>
                        <h2>{msgText('workshop.failedToConnectToStudio')}</h2>
                        <p role="alert">{$t(fault)}</p>
                        <button className="btn primary" onClick={connect}>
                          {msgText('workshop.reconnect')}
                        </button>
                      </>
                    ) : (
                      <Spinner>{msgText('workshop.openingStudio')}</Spinner>
                    )}
                  </div>
                )}
              </Failure>
            </>,
            shadow,
          ),
      )}
    </div>
  )
}
