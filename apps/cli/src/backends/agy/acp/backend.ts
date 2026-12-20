import type { AgentBackend } from '@/agent/core';
import { createCatalogDefinedAcpBackend, type CatalogDefinedAcpBackendOptions } from '@/agent/acp/catalog/createCatalogDefinedAcpBackend';
import { findConnectedServiceChildSelection } from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import { requireProviderCliLaunchSpec } from '@/runtime/managedTools/requireProviderCliLaunchSpec';
import { createAgyBackgroundContinuationSource } from './agyBackgroundContinuationSource';
import { resolveAgyAcpLaunch, resolveAgyMachineProfileDir } from './agyAcpLaunch';
import { importLegacyAgyConversation } from './agyConversationStore';
import { agySessionModelAdapter, withOfferedAgyThoughtLevels } from './modelControls';
import { createAgyQuotaGuard, readAgyQuota } from './quotaModelSwitch';
import { createAgySubagentWork } from './subagents/agySubagentWork';
import { AgyTransport } from './transport';

export type AgyAcpBackendOptions = CatalogDefinedAcpBackendOptions;

export async function createAgyAcpBackend(options: AgyAcpBackendOptions): Promise<AgentBackend> {
  const processEnv = { ...process.env, ...options.env };
  // `agy -p /quota` reads the machine login only, so a connected account gets no quota guard.
  const quotaGuard = !findConnectedServiceChildSelection(processEnv, 'antigravity')
    ? createAgyQuotaGuard({ read: () => readAgyQuota(requireProviderCliLaunchSpec('agy', { processEnv }).command) })
    : null;
  // One owner of the session's child conversations, read by the transport and the turn source alike.
  const subagents = createAgySubagentWork();
  return withOfferedAgyThoughtLevels(createCatalogDefinedAcpBackend('agy', {
    ...options,
    sessionModelAdapter: agySessionModelAdapter,
    transportHandler: new AgyTransport(subagents),
    ...(quotaGuard ? { beforePrompt: quotaGuard } : {}),
    launch: async ({ loadSessionId, resolveDefaultLaunch }) => {
      const command = resolveDefaultLaunch();
      const env = { ...process.env, ...options.env };
      const launch = resolveAgyAcpLaunch(env);
      const profileDir = launch.profileDir ?? resolveAgyMachineProfileDir(env);
      if (loadSessionId) await importLegacyAgyConversation(profileDir, loadSessionId);
      return {
        command: command.command,
        args: [...command.args, ...launch.args],
        env: launch.env,
        unsetEnv: launch.unsetEnv,
        ...(launch.admitInitializedAgent ? { admitInitializedAgent: launch.admitInitializedAgent } : {}),
        requireListedSessionOnLoad: true,
        // Live-verified on agy 1.5.25: session/load replays the whole conversation, session/resume does not.
        preferSessionResume: true,
        providerTurnSource: createAgyBackgroundContinuationSource({}, { profileDir, subagents }),
      };
    },
  }));
}
