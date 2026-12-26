/** 数字 ID 仅在当前数据库内有效，跨会话还需核对 uid。 */
export type DocRef = { documentId: number; uid: string };

export const VIEW_SESSION_TOOL = 'read_view_session';
export const VIEW_PREVIEW_TOOL = 'read_document_preview';

/** 可出现在工具文本及对话历史中的公开定位信息。 */
export type ViewResult = DocRef & {
  title: string;
  revision: number;
  nodeId?: string;
  editorUrl: string;
  embedUrl?: string;
};

/** 仅在视图握手时按需签发，不放入 ViewResult。 */
export type ViewTicket = DocRef & {
  nonce: string;
  viewToken: string;
  expiresAt: number;
};

export type PreviewBlock = {
  nodeId?: string;
  clauseLabel?: string;
  text: string;
};

export type Preview = DocRef & {
  revision: number;
  blocks: PreviewBlock[];
  next?: string;
};

export type Anchor =
  | { nodeId: string }
  | { container: 'foreword' | 'introduction' | 'bibliography' };

export type Quote = DocRef & {
  title: string;
  revision: number;
  clauseLabel?: string;
  anchor?: Anchor;
  selectedText: string;
  prefix: string;
  suffix: string;
  mode: 'located' | 'reference-only';
};

export type Changes = {
  changedNodeIds?: string[];
  deletedNodeIds?: string[];
  versionId?: number;
};
