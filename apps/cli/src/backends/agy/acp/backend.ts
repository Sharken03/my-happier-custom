import type { AgentBackend } from '@/agent/core';
import { createCatalogDefinedAcpBackend, type CatalogDefinedAcpBackendOptions } from '@/agent/acp/catalog/createCatalogDefinedAcpBackend';
import { findConnectedServiceChildSelection } from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import { requireProviderCliLaunchSpec } from '@/runtime/managedTools/requireProviderCliLaunchSpec';
import { createAgyBackgroundContinuationSource } from './agyBackgroundContinuationSource';
import { resolveAgyAcpLaunch, resolveAgyMachineProfileDir } from './agyAcpLaunch';
import { importLegacyAgyConversation } from './agyConversationStore';
import { agySessionModelAdapter, withOfferedAgyThoughtLevels } from './modelControls';
import { createAgyQuotaGuard, readAgyQuota } from './quotaModelSwitch';
import { AgyTransport } from './transport';

export type AgyAcpBackendOptions = CatalogDefinedAcpBackendOptions;

export async function createAgyAcpBackend(options: AgyAcpBackendOptions): Promise<AgentBackend> {
  const processEnv = { ...process.env, ...options.env };
  // `agy -p /quota` reads the machine login only, so a connected account gets no quota guard.
  const quotaGuard = !findConnectedServiceChildSelection(processEnv, 'antigravity')
    ? createAgyQuotaGuard({ read: () => readAgyQuota(requireProviderCliLaunchSpec('agy', { processEnv }).command) })
    : null;
  return withOfferedAgyThoughtLevels(createCatalogDefinedAcpBackend('agy', {
    ...options,
    sessionModelAdapter: agySessionModelAdapter,
    transportHandler: new AgyTransport(),
    ...(quotaGuard ? { beforePrompt: quotaGuard } : {}),
    launch: async ({ loadSessionId, resolveDefaultLaunch }) => {
      const command = resolveDefaultLaunch();
      const env = { ...process.env, ...options.env };
      const launch = resolveAgyAcpLaunch(env);
      if (loadSessionId) await importLegacyAgyConversation(launch.profileDir ?? resolveAgyMachineProfileDir(env), loadSessionId);
      return {
        command: command.command,
        args: [...command.args, ...launch.args],
        env: launch.env,
        unsetEnv: launch.unsetEnv,
        ...(launch.admitInitializedAgent ? { admitInitializedAgent: launch.admitInitializedAgent } : {}),
        requireListedSessionOnLoad: true,
        providerTurnSource: createAgyBackgroundContinuationSource(),
      };
    },
  }));
}
