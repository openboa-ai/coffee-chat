export interface AppEnv {
  DB: D1Database;
  WEB_ORIGIN: string;
  ASSETS?: Fetcher;
  OAUTH_KV?: KVNamespace;
  OAUTH_TX_SECRET?: string;
  LINKEDIN_CLIENT_ID?: string;
  LINKEDIN_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RATE_LIMIT_DISABLED?: string;
}
