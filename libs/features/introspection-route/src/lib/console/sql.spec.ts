import { mergeColumns, selectedColumns } from './sql';

const tables = [{ name: 'files', columns: [{ name: 'path' }] }];

describe('mergeColumns', () => {
  it('keeps the case the database returns for unquoted names', () => {
    expect(
      mergeColumns(
        selectedColumns('SELECT count(*) AS Total FROM files', tables),
        ['Total'],
      ),
    ).toEqual(['Total']);
    expect(
      mergeColumns(selectedColumns('SELECT createdAt, userId FROM t', []), [
        'createdAt',
        'userId',
      ]),
    ).toEqual(['createdAt', 'userId']);
  });

  it('keeps lowercased names when the database lowercases them', () => {
    expect(
      mergeColumns(
        selectedColumns('SELECT id AS Inv FROM sys_invocation', []),
        ['inv'],
      ),
    ).toEqual(['inv']);
  });

  it('keeps predicted columns the result does not have', () => {
    expect(
      mergeColumns(selectedColumns('SELECT path, size FROM files', tables), [
        'path',
      ]),
    ).toEqual(['path', 'size']);
  });
});
