import { useState } from 'react';
import { useListDeployments } from '@restate/data-access-admin-api-hooks';
import { useSupportsDeploymentVersions } from '@restate/features-deployment';
import { FormFieldCheckbox, FormFieldInput } from '@restate/ui-form-field';
import { RestateError } from '@restate/util-errors';
import { useRegisterDeploymentContext } from './Context';
import { formatList } from '@restate/util-intl';

const VERSION_ID_MAX_LENGTH = 100;
export const VERSION_ID_PATTERN = `(?!dp_)(?=.*[A-Za-z0-9])[A-Za-z0-9._\\-]{1,${VERSION_ID_MAX_LENGTH}}`;

export function useCanSetVersion() {
  const supportsVersions = useSupportsDeploymentVersions();
  const { isRegister } = useRegisterDeploymentContext();
  return isRegister && supportsVersions;
}

export function VersionFields() {
  const { isPending, error, services, dryRunDeploymentId, shouldForce } =
    useRegisterDeploymentContext();
  const { data } = useListDeployments({ refetchOnMount: false });
  const existing =
    shouldForce && dryRunDeploymentId
      ? data?.deployments.get(dryRunDeploymentId)
      : undefined;
  const isOverride = Boolean(existing);
  const existingVersionId = existing?.version_id ?? undefined;
  const existingRole = existing ? data?.roles?.get(existing.id) : undefined;
  const movingServices = (services ?? [])
    .map(({ name }) => name)
    .filter((name) => {
      const latestId = data?.services.get(name)?.latestDeploymentId;
      return latestId !== undefined && latestId !== existing?.id;
    });
  const staysLatest = Boolean(
    existingRole &&
    existingRole.latestFor.length > 0 &&
    existingRole.newerFor.length === 0 &&
    existingRole.olderFor.length === 0 &&
    movingServices.length === 0,
  );
  const staysStaged = Boolean(existingRole && existingRole.newerFor.length > 0);
  const [typedVersionId, setVersionId] = useState<string>();
  const [checkedLatest, setIsLatest] = useState<boolean>();
  const versionId = typedVersionId ?? existingVersionId ?? '';
  const tooLong = versionId.length > VERSION_ID_MAX_LENGTH;
  const isLatest = checkedLatest ?? !isOverride;
  const [errorVersionId, setErrorVersionId] = useState<string>();
  const canSetVersion = useCanSetVersion();

  const versionError =
    error instanceof RestateError &&
    (error.restateCode === 'META0019' || error.restateCode === 'META0018')
      ? error
      : undefined;
  if (versionError && errorVersionId === undefined) {
    setErrorVersionId(versionId);
  }
  if (!versionError && errorVersionId !== undefined) {
    setErrorVersionId(undefined);
  }
  const showServerError = Boolean(versionError) && errorVersionId === versionId;

  if (!canSetVersion) {
    return null;
  }

  const soloServices = (services ?? [])
    .map(({ name }) => name)
    .filter((name) => {
      const service = data?.services.get(name);
      if (!data) {
        return false;
      }
      return (
        !service ||
        Object.values(service.deployments)
          .flat()
          .every((id) => id === existing?.id)
      );
    });
  const isOnlyDeployment =
    soloServices.length > 0 && soloServices.length === (services ?? []).length;

  return (
    <div className="flex flex-col gap-4">
      <FormFieldInput
        name="version_id"
        value={versionId}
        onChange={setVersionId}
        disabled={isPending}
        pattern={VERSION_ID_PATTERN}
        required={Boolean(existingVersionId)}
        placeholder="e.g. greeter-v2"
        isInvalid={tooLong || showServerError || undefined}
        errorMessage={(errors) => {
          if (tooLong) {
            return `Version IDs can have up to ${VERSION_ID_MAX_LENGTH} characters. You entered ${versionId.length}.`;
          }
          if (showServerError && versionError) {
            return versionError.restateCode === 'META0019'
              ? 'Another deployment already uses this version ID. Pick another ID, or delete that deployment first'
              : versionError.message;
          }
          if (errors.validationDetails.valueMissing && existingVersionId) {
            return "Version IDs can't be removed. Keep the current ID or enter a new one";
          }
          if (errors.validationDetails.patternMismatch) {
            return versionId.startsWith('dp_')
              ? "Version IDs can't start with dp_"
              : /^[._-]+$/.test(versionId)
                ? 'Use at least one letter or digit'
                : 'Use only letters, digits, dots, dashes and underscores';
          }
          return errors.validationErrors;
        }}
        label={
          <>
            <span slot="title">Version ID</span>
            <span slot="description" className="block text-0.5xs leading-5">
              {existingVersionId ? (
                <>
                  A new ID renames this deployment. Requests with{' '}
                  <code className="wrap-anywhere">
                    <span className="whitespace-nowrap">
                      x-restate-deployment-version:
                    </span>{' '}
                    {existingVersionId}
                  </code>{' '}
                  will then fail with 404
                </>
              ) : (
                'Optional. A unique ID, like greeter-v2. Use it in the version header to run requests on this deployment'
              )}
            </span>
          </>
        }
      />
      {staysLatest || isOnlyDeployment ? (
        <>
          <input type="hidden" name="latest" value="true" />
          <p className="text-0.5xs leading-5 text-muted">
            {staysLatest
              ? "It's the latest and stays the latest"
              : "It'll be the latest, since no other deployment serves its services"}
          </p>
        </>
      ) : (
        <FormFieldCheckbox
          name="latest"
          value="true"
          checked={isLatest}
          disabled={isPending}
          direction="right"
          onChange={setIsLatest}
        >
          <span slot="title" className="text-sm font-medium text-secondary">
            Make it the latest
          </span>
          <span
            slot="description"
            className="block text-0.5xs leading-5 text-muted"
          >
            {isLatest
              ? 'New invocations of its services run on it right away'
              : existingRole && existingRole.latestFor.length > 0
                ? `It stays the latest for ${formatList(existingRole.latestFor)}${
                    movingServices.length > 0
                      ? `. New invocations of ${formatList(movingServices)} still run on the current latest`
                      : ''
                  }`
                : `${staysStaged ? 'It stays staged.' : "It'll be staged."} New invocations still run on the current latest${
                    soloServices.length > 0
                      ? `, except for ${formatList(soloServices)}, which no other deployment serves`
                      : '. Requests with its version header run here'
                  }`}
          </span>
        </FormFieldCheckbox>
      )}
    </div>
  );
}
