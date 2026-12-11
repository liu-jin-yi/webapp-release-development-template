import application from 'vinext/server/fetch-handler';
import { recoveryFetch, type RecoveryEnvironment, type RecoveryFetchHandler } from './release-control';

export default {
  fetch: recoveryFetch(application.fetch as RecoveryFetchHandler),
} satisfies ExportedHandler<RecoveryEnvironment>;
