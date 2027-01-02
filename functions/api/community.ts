// SPDX-License-Identifier: AGPL-3.0-only
import { handleCommunity, type Bindings } from '../../apps/community/api.ts'

export const onRequest = ({ request, env }: { request: Request; env: Bindings }) =>
  handleCommunity(request, env)
