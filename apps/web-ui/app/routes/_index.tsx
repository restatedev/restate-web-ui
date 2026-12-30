import { type ClientLoaderFunction, redirect } from 'react-router';
import { scopedBaseUrl } from '@restate/util-scope';

export const clientLoader: ClientLoaderFunction = ({ request, params }) => {
  const url = new URL(request.url);
  return redirect(
    `${scopedBaseUrl('', params['scope'])}/overview${url.search}`,
  );
};
export default () => null;
