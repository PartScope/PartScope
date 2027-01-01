import { $t, msgText } from '@partscope/i18n'
import { LanguageSwitch } from '@partscope/i18n/react'
import { createRoot } from 'react-dom/client'
import { Workshop, Failure } from './Workspace'
import { Spinner, Button } from './common'
import { errorMessage, boot } from './api'
import '../lib/type.css'
import './app.css'
import './canvas.css'
import './editors.css'
import './narrow.css'
import './stock.css'
import './crew.css'
import './chat.css'
import './seats.css'
import './inspection.css'
import './crew-steps.css'
import './workbench.css'
window.PS_ASSETS = { ...window.PS_ASSETS, studio: './world/studio.hdr' }
document.title = 'PartScope · ' + msgText('shell.workshop')
const host = document.getElementById('root')
if (!host) throw Error('Workshop root missing')
const root = createRoot(host)
root.render(
  <div className="fatal">
    <Spinner>{msgText('workshop.openLocalDatabase')}</Spinner>
  </div>,
)
boot()
  .then((base) =>
    root.render(
      <Failure>
        <Workshop base={base} />
        <div className="workshopLanguage">
          <LanguageSwitch />
        </div>
      </Failure>,
    ),
  )
  .catch((e: unknown) =>
    root.render(
      <section className="fatal" role="alert">
        <h2>{msgText('workshop.notConnectedToLocalStudio')}</h2>
        <p>{$t(errorMessage(e))}</p>
        <Button kind="primary" onClick={() => location.reload()}>
          {msgText('shell.retry')}
        </Button>
      </section>,
    ),
  )
