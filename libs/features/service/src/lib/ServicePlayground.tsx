import { useSearchParams } from 'react-router';
import { SERVICE_PLAYGROUND_QUERY_PARAM } from './constants';
import {
  ComplementaryWithSearchParam,
  useParamValue,
} from '@restate/ui-layout';
import { clearPlaygroundHandler, PANEL_QUERY_PARAM } from '@restate/util-panel';
import {
  ServicePlaygroundPanel,
  ServicePlaygroundSheet,
} from './PlaygroundViews';
import {
  PrivatePlaygroundPanel,
  PrivatePlaygroundSheet,
  useIsPrivateService,
} from './PrivatePlaygroundNote';

export function ServicePlayground() {
  const [searchParams] = useSearchParams();
  const service = searchParams.get(SERVICE_PLAYGROUND_QUERY_PARAM);
  const isDocked =
    searchParams.get(PANEL_QUERY_PARAM) === SERVICE_PLAYGROUND_QUERY_PARAM;
  const isPrivate = useIsPrivateService(service);

  return (
    <>
      <ComplementaryWithSearchParam
        paramName={SERVICE_PLAYGROUND_QUERY_PARAM}
        onCloseQueryParam={clearPlaygroundHandler}
      >
        <ServicePlaygroundPanelContent />
      </ComplementaryWithSearchParam>
      {service &&
        !isDocked &&
        (isPrivate ? (
          <PrivatePlaygroundSheet service={service} />
        ) : (
          <ServicePlaygroundSheet service={service} />
        ))}
    </>
  );
}

function ServicePlaygroundPanelContent() {
  const service = useParamValue();
  const isPrivate = useIsPrivateService(service);
  if (isPrivate) {
    return <PrivatePlaygroundPanel />;
  }
  return service ? <ServicePlaygroundPanel service={service} /> : null;
}
