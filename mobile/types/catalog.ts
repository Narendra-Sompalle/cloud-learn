export type CatalogTopic = {
  id: string
  title: string
  summary?: string
  duration?: string
  is_required?: boolean
  duration_minutes?: number
  content_html?: string | null
  simple_explanation?: string
  simple_example?: string
  example?: string
  terms?: string[]
  documentation_links?: { title: string; url: string; is_sample?: boolean }[]
}

export type CatalogCredential = {
  id: string
  name: string
  code?: string
  exam_code?: string
}

export type CatalogPath = {
  id: string
  name?: string
  title?: string
  description?: string
  provider_name?: string
  provider_id?: string
  provider?: string
  level?: string
  estimated_hours?: number
  hours?: number
  topic_count?: number
  image_url?: string | null
  topics?: CatalogTopic[]
  ordered_topics?: CatalogTopic[]
  credentials?: CatalogCredential[]
  assets?: { asset_type?: string; public_url?: string; alt_text?: string }[]
}

export type CatalogResponse = {
  providers?: { id: string; name: string }[]
  paths?: CatalogPath[]
  items?: CatalogPath[]
}
