import type { Material } from './types'

export type NarrativePromptKind = 'background' | 'process' | 'feeling' | 'transition' | 'free'

export const NARRATIVE_PROMPTS: {
  kind: NarrativePromptKind
  label: string
  description: string
  cue: string
}[] = [
  {
    kind: 'background',
    label: '开头背景',
    description: '先讲清事情发生前的处境、缘由或期待。',
    cue: '可以先说说事情发生前，你当时处在怎样的情境里。',
  },
  {
    kind: 'process',
    label: '中间过程',
    description: '补上照片没有记录下来的经过和变化。',
    cue: '可以从照片没有留下来的那段经过讲起。',
  },
  {
    kind: 'transition',
    label: '转折与过渡',
    description: '连接前后两段经历，讲发生了什么变化。',
    cue: '可以讲讲前后两段经历之间，发生了什么变化。',
  },
  {
    kind: 'feeling',
    label: '回看感受',
    description: '说说当时的感受，或现在回看时的理解。',
    cue: '可以说当时是什么感受，也可以说现在回看时有什么不同。',
  },
  {
    kind: 'free',
    label: '自由讲述',
    description: '不预设方向，从此刻最想说的地方开始。',
    cue: '从此刻最想说的地方开始就好，不需要先整理成完整故事。',
  },
]

export function isNarrative(material: Material | undefined): boolean {
  return material?.kind === 'narrative' || material?.kind === 'text'
}

export function narrativeTitle(material: Material): string {
  return material.note || material.filename || '一段讲述'
}

export function narrativeCue(label: string | undefined): string {
  return NARRATIVE_PROMPTS.find((prompt) => prompt.label === label)?.cue
    ?? NARRATIVE_PROMPTS[NARRATIVE_PROMPTS.length - 1].cue
}
