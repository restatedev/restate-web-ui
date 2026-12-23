import { adminApi } from './adminApi';

const baseUrl = 'http://localhost:9070';

it('refreshes configuration when the user returns to the tab, but not SQL', () => {
  expect(adminApi('query', '/deployments', 'get', { baseUrl })).toMatchObject({
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });
  expect(
    adminApi('query', '/query/deployments/drained', 'get', { baseUrl }),
  ).toMatchObject({
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });
});
