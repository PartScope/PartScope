import en from '../en/review.json' with { type: 'json' }
import zh from '../zh-CN/review.json' with { type: 'json' }
// Self-contained review pages run offline, outside the main application.
export const reviewMessages = { en, 'zh-CN': zh } as const
