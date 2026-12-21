import type { ReactNode } from 'react';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { useRestateContext } from '@restate/features-restate-context';
import { Badge } from '@restate/ui-badge';
import { FormFieldSelect } from '@restate/ui-form-field';
import { Icon, IconName } from '@restate/ui-icons';
import { ListBoxItem } from '@restate/ui-listbox';
import { TruncateWithTooltip } from '@restate/ui-tooltip';
import { tv } from '@restate/util-styles';
import { resolveDeploymentEndpoint } from './deploymentLabel';
import { useDeploymentPairs } from './LatestRevisionDeployment';
import { Revision } from './Revision';
import { ServiceRevisionLabel } from './ServiceRevisionLabel';
import { VersionId } from './VersionId';

const optionStyles = tv({
  slots: {
    base: '@container/option flex min-w-0 flex-auto items-center gap-1.5',
    name: 'flex min-w-0 flex-auto items-center gap-1.5',
    iconBox: 'h-6 w-6 shrink-0 rounded-md border bg-surface shadow-xs',
    icon: 'h-full w-full p-1',
    address: 'min-w-0',
    chip: 'max-w-[24ch] min-w-0 rounded-sm py-0.5',
    chipIcon: 'mr-0.5 shrink-0',
    chipText: 'min-w-0',
    revision: 'bg-surface',
  },
  variants: {
    hasVersion: {
      true: { address: '@max-sm/option:hidden' },
    },
  },
});

function DeploymentOption({
  deploymentId,
  serviceName,
  revision,
}: {
  deploymentId: string;
  serviceName: string;
  revision: number;
}) {
  const { data } = useListDeployments();
  const { tunnel } = useRestateContext();
  const deployment = data?.deployments.get(deploymentId);
  const { endpoint, icon, tunnelName } = resolveDeploymentEndpoint(
    deployment,
    tunnel,
  );
  const styles = optionStyles({ hasVersion: Boolean(deployment?.version_id) });
  return (
    <span className={styles.base()}>
      <span className={styles.name()}>
        <span className={styles.iconBox()}>
          <Icon name={icon} tone="subtle" className={styles.icon()} />
        </span>
        {tunnelName && (
          <Badge size="xs" mono className={styles.chip()}>
            <Icon
              name={IconName.AtSign}
              size="xs"
              className={styles.chipIcon()}
            />
            <TruncateWithTooltip
              hideCopy
              containerClassName={styles.chipText()}
            >
              {tunnelName}
            </TruncateWithTooltip>
          </Badge>
        )}
        <TruncateWithTooltip hideCopy containerClassName={styles.address()}>
          {endpoint ?? deploymentId}
        </TruncateWithTooltip>
        {deployment?.version_id && (
          <Badge size="xs" mono className={styles.chip()}>
            <VersionId value={deployment.version_id} hideCopy />
          </Badge>
        )}
      </span>
      <ServiceRevisionLabel deploymentId={deploymentId} service={serviceName} />
      <Revision revision={revision} className={styles.revision()} />
    </span>
  );
}

export function DeploymentSelect({
  serviceName,
  value,
  onChange,
  label,
  className,
}: {
  serviceName: string;
  value?: string;
  onChange: (deploymentId?: string) => void;
  label?: ReactNode;
  className?: string;
}) {
  const { pairs, latest } = useDeploymentPairs(serviceName);
  const unavailable =
    value !== undefined && !pairs.some(({ id }) => id === value);
  if (!latest || (pairs.length < 2 && !unavailable)) {
    return null;
  }
  return (
    <FormFieldSelect
      label={label}
      placeholder={unavailable ? 'Choose a deployment' : 'Deployment'}
      selectedKey={unavailable ? null : (value ?? latest.id)}
      onSelectionChange={(key) =>
        key !== null && onChange(key === latest.id ? undefined : String(key))
      }
      className={className}
    >
      {pairs.map(({ id, revision }) => (
        <ListBoxItem key={id} value={id}>
          <DeploymentOption
            deploymentId={id}
            serviceName={serviceName}
            revision={revision}
          />
        </ListBoxItem>
      ))}
    </FormFieldSelect>
  );
}
