export interface Project {
  id: number
  name: string
  time_range: string
  location: string
  kind: string
  background: string
  created_at: string
  updated_at: string
  material_count: number
  narrated_count: number
}

export interface Material {
  id: number
  project_id: number
  kind: 'photo' | 'text' | 'audio' | 'other'
  filename: string
  taken_at: string | null
  tz_offset_minutes: number | null
  time_reliable: boolean
  manual_order: number | null
  important: boolean
  auxiliary: boolean
  skipped: boolean
  note: string
  text_content: string
  created_at: string
  narration_count: number
}

export interface MemoryEvent {
  id: number
  project_id: number
  material_id: number | null
  type: 'narration' | 'note_only' | 'ai_response' | 'user_confirm' | 'user_correction' | 'system'
  content: string
  created_at: string
}

export interface DigestEntry {
  id: number
  project_id: number
  category: string
  content: string
  status: string
  source_event_ids: number[]
  updated_at: string
}
