export interface MailAccountInfo {
  scope?: 'owner' | 'personal'; // 'personal' = staff ka apna mailbox
  configured: boolean;
  email: string;
  displayName: string;
  user: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  signature: string;
  hasPassword: boolean;
}

export interface MailAccountInput {
  email: string;
  displayName: string;
  user?: string;
  password?: string; // khali = purana password rakho
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  signature: string;
}

export interface MailFolder {
  path: string;
  name: string;
  specialUse: string;
  unseen: number;
  total: number;
}

export interface MailAddress {
  name?: string;
  address: string;
}

export interface MailListItem {
  uid: number;
  subject: string;
  from?: MailAddress;
  to: MailAddress[];
  date: string;
  seen: boolean;
  flagged: boolean;
  hasAttachments: boolean;
}

export interface MailListResponse {
  items: MailListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface MailAttachmentMeta {
  index: number;
  filename: string;
  contentType: string;
  size: number;
}

export interface MailDetail {
  uid: number;
  folder: string;
  subject: string;
  from?: MailAddress;
  to: MailAddress[];
  cc: MailAddress[];
  replyTo?: MailAddress;
  date: string;
  html: string;
  text: string;
  attachments: MailAttachmentMeta[];
  messageId: string;
  references: string[];
  seen: boolean;
  flagged: boolean;
  hasRemoteImages: boolean;
}

export interface SendMailPayload {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  html: string;
  attachments: { filename: string; contentType: string; base64: string }[];
  inReplyTo?: string;
  references?: string[];
  replyTo?: { folder: string; uid: number };
  forward?: { folder: string; uid: number; attachmentIndexes?: number[] };
}

