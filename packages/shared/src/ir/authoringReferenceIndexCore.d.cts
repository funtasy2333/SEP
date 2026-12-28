export declare const AUTHORING_REFERENCE_TOPICS: readonly [
  'index',
  'overview',
  'context',
  'paragraph',
  'list',
  'table',
  'figure',
  'formula',
  'note',
  'clause',
  'term',
  'bibliography',
  'issues',
  'conventions',
  'replace',
  'template',
  'patch_table',
  'full',
];

export type AuthoringReferenceTopic = (typeof AUTHORING_REFERENCE_TOPICS)[number];

export interface AuthoringReferenceTopicMeta {
  topic: AuthoringReferenceTopic;
  label: string;
  summary: string;
}

export declare const AUTHORING_REFERENCE_TOPIC_META: readonly AuthoringReferenceTopicMeta[];
export declare const MAX_AUTHORING_TOPICS_PER_CALL: number;

export declare function buildAuthoringReferenceIndex(markdown?: string): string;
export declare function sliceAuthoringReference(
  markdown: string,
  topic: AuthoringReferenceTopic,
): string;
export declare function getAuthoringReferenceContent(
  markdown: string,
  options?: {
    topic?: AuthoringReferenceTopic;
    topics?: readonly AuthoringReferenceTopic[];
  },
): string;
