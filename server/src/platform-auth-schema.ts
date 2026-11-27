// 第一条由 Better Auth 1.7.28 的 getMigrations 生成加白名单表；升级认证库时重新生成并追加迁移，不改已执行版本。第二条是成员昵称与 Telegram ID，第三条是成员标签。
export const PLATFORM_AUTH_MIGRATIONS = [String.raw`
create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);

create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);

create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

create table "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);

create index "session_userId_idx" on "session" ("userId");

create index "account_userId_idx" on "account" ("userId");

create index "verification_identifier_idx" on "verification" ("identifier");

CREATE TABLE platform_allowlist (
  email TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
`, String.raw`
CREATE TABLE platform_member_profile (
  email TEXT PRIMARY KEY,
  nickname TEXT NOT NULL DEFAULT '',
  tg_id TEXT NOT NULL DEFAULT ''
);
`, String.raw`
CREATE TABLE platform_member_tag (
  email TEXT NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY (email, tag)
);
CREATE INDEX platform_member_tag_tag_idx ON platform_member_tag (tag);
`] as const;
