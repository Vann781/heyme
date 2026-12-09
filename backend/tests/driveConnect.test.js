import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDriveFolderId, isValidDriveId } from '../src/services/googleDrive.js';

describe('parseDriveFolderId', () => {
  const id = '1A2b3C4d5E6f7G8h9I0jKlMnOpQ';

  it('reads a raw folder id', () => {
    assert.equal(parseDriveFolderId(id), id);
  });

  it('reads /folders/<id> links with query params', () => {
    assert.equal(parseDriveFolderId(`https://drive.google.com/drive/folders/${id}`), id);
    assert.equal(parseDriveFolderId(`https://drive.google.com/drive/folders/${id}?usp=sharing`), id);
    assert.equal(parseDriveFolderId(`https://drive.google.com/drive/u/0/folders/${id}`), id);
  });

  it('reads open?id=<id> links', () => {
    assert.equal(parseDriveFolderId(`https://drive.google.com/open?id=${id}`), id);
  });

  it('returns null for junk', () => {
    assert.equal(parseDriveFolderId(''), null);
    assert.equal(parseDriveFolderId('not a link'), null);
    assert.equal(parseDriveFolderId(null), null);
  });

  it('only accepts well-formed ids', () => {
    assert.equal(isValidDriveId(id), true);
    assert.equal(isValidDriveId('short'), false);
  });
});
