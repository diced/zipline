import enabled from '../oauth/enabled';
import { version } from '../version';
import type { Config } from './validate';

export type SafeConfig = ReturnType<typeof safeConfig>;

export function safeConfig(config: Config) {
  const { chunks, files, features, website, mfa, oauth } = config;

  return {
    chunks: { enabled: chunks?.enabled, max: chunks?.max, size: chunks?.size },
    files: {
      maxFileSize: files.maxFileSize,
      maxFilesPerUpload: files.maxFilesPerUpload,
      defaultFormat: files.defaultFormat,
      defaultCompressionFormat: files.defaultCompressionFormat,
      defaultExpiration: files.defaultExpiration,
      maxExpiration: files.maxExpiration,
      extensionlessUrls: files.extensionlessUrls,
    },
    urls: { route: config.urls?.route },
    fileRequests: { route: config.fileRequests?.route },
    features: {
      fileRequests: features.fileRequests,
      metrics: {
        enabled: features.metrics?.enabled,
        adminOnly: features.metrics?.adminOnly,
      },
    },
    domains: config.domains,
    defaultDomain: config.core.defaultDomain,
    invites: { enabled: config.invites?.enabled },
    website: {
      title: website.title,
      titleLogo: website.titleLogo,
      externalLinks: website.externalLinks?.map(({ name, url }) => ({ name, url })),
    },
    mfa: {
      totp: { enabled: mfa?.totp?.enabled },
      passkeys: { enabled: mfa?.passkeys?.enabled },
    },
    oauthEnabled: enabled(config),
    oauth: {
      bypassLocalLogin: oauth.bypassLocalLogin,
      loginOnly: oauth.loginOnly,
    },
    version,
  };
}
