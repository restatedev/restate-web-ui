import type { ReactNode } from 'react';
import { FormFieldSelect } from '@restate/ui-form-field';
import { ListBoxItem } from '@restate/ui-listbox';
import { Deployment } from './Deployment';
import { useDeploymentPairs } from './LatestRevisionDeployment';
import { Revision } from './Revision';
import { ServiceRevisionLabel } from './ServiceRevisionLabel';

export function useHasDeploymentChoice(serviceName: string) {
  return useDeploymentPairs(serviceName).pairs.length > 1;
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
  if (!latest || pairs.length < 2) {
    return null;
  }
  const selected = pairs.some(({ id }) => id === value) ? value : latest.id;
  return (
    <FormFieldSelect
      label={label}
      placeholder="Deployment"
      selectedKey={selected}
      onSelectionChange={(key) =>
        onChange(key === null || key === latest.id ? undefined : String(key))
      }
      className={className}
    >
      {pairs.map(({ id, revision }) => (
        <ListBoxItem key={id} value={id}>
          <span className="flex min-w-0 flex-auto items-center gap-1.5">
            <Deployment
              deploymentId={id}
              showLink={false}
              className="min-w-0 flex-auto [&_.badge]:bg-tint-subtle [&>*]:text-inherit"
            />
            <ServiceRevisionLabel deploymentId={id} service={serviceName} />
            <Revision revision={revision} className="text-inherit" />
          </span>
        </ListBoxItem>
      ))}
    </FormFieldSelect>
  );
}
