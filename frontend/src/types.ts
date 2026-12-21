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
  cover_material_id: number | null
  last_narrated_at: string | null
}

export interface Material {
  id: number
  project_id: number
  kind: 'photo' | 'text' | 'narrative' | 'audio' | 'other'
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
  preview: string
}

export interface MemoryEvent {
  id: number
  project_id: number
  material_id: number | null
  type: 'narration' | 'note_only' | 'ai_response' | 'user_confirm' | 'user_correction' | 'system'
  content: string
  created_at: string
}

export interface AgyModelOption {
  id: string
  label: string
  group: string
}

export interface AgyRuntimeInfo {
  available: boolean
  version: string
  account: string
  detail: string
  default_response_model: string
  default_digest_model: string
  models: AgyModelOption[]
}

export interface SystemStatus {
  app: {
    provider: string
    project_count: number
    material_count: number
    event_count: number
    db_size_bytes: number
  }
  bridge: {
    configured: boolean
    reachable: boolean
    latency_ms?: number
    protocol?: number
    error?: string
  }
  agy: AgyRuntimeInfo
  /** 当前模型选择；空串 = 跟随服务端默认配置 */
  models: {
    response_model: string
    digest_model: string
  }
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
