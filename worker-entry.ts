import application from 'vinext/server/fetch-handler';
import { recoveryFetch, type RecoveryEnvironment } from './release-control';

export default {
  fetch: recoveryFetch(application.fetch as ExportedHandler<RecoveryEnvironment>['fetch']),
} satisfies ExportedHandler<RecoveryEnvironment>;
