import { EXPERIMENTAL_TableFeature, type FeatureProviderServer } from '@payloadcms/richtext-lexical'

/**
 * Rich text features for blog article content: Payload's defaults plus
 * tables. Shared by the Blog Posts field and the Google Drive import so both
 * understand the same content (e.g. a comparison table in a Word/Google Doc).
 */
export const blogEditorFeatures = ({
  defaultFeatures,
}: {
  defaultFeatures: FeatureProviderServer<any, any, any>[]
}): FeatureProviderServer<any, any, any>[] => [...defaultFeatures, EXPERIMENTAL_TableFeature()]
