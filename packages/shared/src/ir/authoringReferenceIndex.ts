/**
 * 写作参考分层索引与按主题切分（纯函数，无 Node API 依赖）。
 *
 * 实际逻辑位于 `authoringReferenceIndexCore.cjs`，以同时兼容 Node 20+ 同步脚本与 TS/Vite/Webpack/Jest。
 */

import core from './authoringReferenceIndexCore.cjs';

export type {
  AuthoringReferenceTopic,
  AuthoringReferenceTopicMeta,
} from './authoringReferenceIndexCore.cjs';

export const {
  AUTHORING_REFERENCE_TOPICS,
  AUTHORING_REFERENCE_TOPIC_META,
  MAX_AUTHORING_TOPICS_PER_CALL,
  buildAuthoringReferenceIndex,
  sliceAuthoringReference,
  getAuthoringReferenceContent,
} = core;
