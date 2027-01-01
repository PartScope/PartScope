import { $t, msgText } from '@partscope/i18n'
import React from 'react'
type State = { error: Error | null; attempt: number }
export class ViewBoundary extends React.Component<React.PropsWithChildren, State> {
  state: State = { error: null, attempt: 0 }
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }
  render() {
    if (!this.state.error)
      return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>
    return (
      <section className="stage" style={{ padding: '12% 8%', lineHeight: 2.2 }}>
        <h2>{msgText('shell.couldnTLoadThe3dView')}</h2>
        <p>{$t(this.state.error.message)}</p>
        <button
          className="primary"
          onClick={() => this.setState((x) => ({ attempt: x.attempt + 1, error: null }))}
        >
          {msgText('shell.reloadModel')}
        </button>
      </section>
    )
  }
}
