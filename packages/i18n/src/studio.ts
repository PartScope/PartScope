import { register } from './index.ts'
import workshop from '../en/workshop.json' with { type: 'json' }
import chinese from '../zh-CN/workshop.json' with { type: 'json' }
register(workshop, chinese)
