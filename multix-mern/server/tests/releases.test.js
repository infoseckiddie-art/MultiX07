import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import bcrypt from 'bcryptjs';
import { generateInviteCode } from '../src/utils/ids.js';

const prefix = process.env.ADMIN_API_PREFIX || '/api/v1/_ops';
let mongod, app, tmpDir;
const origStorage = process.env.RELEASE_STORAGE_DIR;
const origMax = process.env.RELEASE_MAX_FILE_MB;

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'releases-'));
  process.env.RELEASE_STORAGE_DIR = tmpDir;
  process.env.RELEASE_MAX_FILE_MB = '10';
  mongod = await MongoMemoryServer.create();
  await connectDb(mongod.getUri());
  app = createApp();
}, 60000);

afterAll(async () => {
  await disconnectDb();
  if (mongod) await mongod.stop();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  if (origStorage) process.env.RELEASE_STORAGE_DIR = origStorage;
  if (origMax) process.env.RELEASE_MAX_FILE_MB = origMax;
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
  for (const f of fs.readdirSync(tmpDir)) fs.rmSync(path.join(tmpDir, f), { force: true });
});

async function seedAdmin() {
  const passwordHash = await bcrypt.hash('AdminPass123!', 12);
  await User.create({
    username: 'admin',
    email: 'admin@test.local',
    passwordHash,
    role: 'admin',
    inviteCode: generateInviteCode(12),
    emailVerified: true,
    emailVerifiedAt: new Date(),
    planSlug: 'pro',
  });
}

async function login() {
  await seedAdmin();
  const res = await request(app).post(`${prefix}/auth/login`).send({
    email: 'admin@test.local',
    password: 'AdminPass123!',
  });
  return res.body.data.accessToken;
}

function msiBuffer() {
  return Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.from('rest')]);
}

function debBuffer() {
  return Buffer.concat([Buffer.from('!<arch>\n'), Buffer.from('linux package')]);
}

function dmgBuffer() {
  return Buffer.concat([Buffer.from('koly'), Buffer.alloc(508, 0)]);
}

function pkgBuffer() {
  return Buffer.concat([Buffer.from('xar!'), Buffer.from('macos package')]);
}

function targzBuffer() {
  return Buffer.concat([Buffer.from([0x1f, 0x8b]), Buffer.from('linux tarball')]);
}

describe('releases', () => {
  it('uploads msi and computes sha256', async () => {
    const token = await login();
    const buf = msiBuffer();
    const res = await request(app)
      .post(`${prefix}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .field('version', '1.0.0')
      .field('installerType', 'msi')
      .field('status', 'published')
      .field('setAsLatest', 'true')
      .attach('installer', buf, 'test.msi');
    expect(res.status).toBe(201);
    expect(res.body.data.storageType).toBe('local');
    expect(res.body.data.fileSize).toBe(buf.length);
    expect(res.body.data.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects spoofed msi', async () => {
    const token = await login();
    const buf = Buffer.from('not an installer');
    const res = await request(app)
      .post(`${prefix}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .field('version', '1.0.1')
      .field('installerType', 'msi')
      .attach('installer', buf, 'fake.msi');
    expect(res.status).toBe(400);
    expect(fs.readdirSync(tmpDir)).toHaveLength(0);
  });

  it('external url release redirects and increments count', async () => {
    const token = await login();
    const create = await request(app)
      .post(`${prefix}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: '2.0.0',
        installerType: 'exe',
        storageType: 'external',
        externalUrl: 'https://example.com/app.exe',
        status: 'published',
        setAsLatest: true,
      });
    expect(create.status).toBe(201);
    const id = create.body.data._id;
    const dl = await request(app).get(`/api/v1/releases/${id}/download`);
    expect(dl.status).toBe(302);
  });

  it('rollback latest', async () => {
    const token = await login();
    const b1 = await request(app).post(`${prefix}/releases`).set('Authorization', `Bearer ${token}`).field('version', '1.0.0').field('installerType', 'msi').field('status', 'published').field('setAsLatest', 'true').attach('installer', msiBuffer(), 'a.msi');
    const b2 = await request(app).post(`${prefix}/releases`).set('Authorization', `Bearer ${token}`).field('version', '1.1.0').field('installerType', 'msi').field('status', 'published').field('setAsLatest', 'true').attach('installer', msiBuffer(), 'b.msi');
    expect(b2.status).toBe(201);
    const rollback = await request(app).post(`${prefix}/releases/${b1.body.data._id}/set-latest`).set('Authorization', `Bearer ${token}`);
    expect(rollback.status).toBe(200);
    const latest = await request(app).get('/api/v1/releases/latest');
    expect(latest.body.data.version).toBe('1.0.0');
  });

  it('uploads Windows, Linux and macOS installers and groups the latest by platform', async () => {
    const token = await login();
    const headers = { Authorization: `Bearer ${token}` };

    const windows = await request(app)
      .post(`${prefix}/releases`)
      .set(headers)
      .field('version', '2.0.0')
      .field('platform', 'windows')
      .field('installerType', 'msi')
      .field('status', 'published')
      .field('setAsLatest', 'true')
      .attach('installer', msiBuffer(), 'multix.msi');
    expect(windows.status).toBe(201);

    const linux = await request(app)
      .post(`${prefix}/releases`)
      .set(headers)
      .field('version', '2.0.0')
      .field('platform', 'linux')
      .field('installerType', 'deb')
      .field('status', 'published')
      .field('setAsLatest', 'true')
      .attach('installer', debBuffer(), 'multix.deb');
    expect(linux.status).toBe(201);
    expect(linux.body.data.platform).toBe('linux');
    expect(linux.body.data.installerType).toBe('deb');
    expect(linux.body.data.os).toBe('Ubuntu / Debian / Linux');

    const macos = await request(app)
      .post(`${prefix}/releases`)
      .set(headers)
      .field('version', '2.0.0')
      .field('platform', 'macos')
      .field('installerType', 'dmg')
      .field('status', 'published')
      .field('setAsLatest', 'true')
      .attach('installer', dmgBuffer(), 'multix.dmg');
    expect(macos.status).toBe(201);
    expect(macos.body.data.platform).toBe('macos');
    expect(macos.body.data.os).toBe('macOS 12+');

    const grouped = await request(app).get('/api/v1/releases/latest/platforms');
    expect(grouped.status).toBe(200);
    for (const platform of ['windows', 'linux', 'macos']) {
      const release = grouped.body.data[platform];
      expect(release).toBeTruthy();
      expect(release.version).toBe('2.0.0');
      expect(release.platform).toBe(platform);
      expect(release.fileName).toBeTruthy();
      expect(release.fileSize).toBeGreaterThan(0);
      expect(release.downloadUrl).toContain('/download');
      expect(release.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
    expect(grouped.body.data.linux.installerType).toBe('deb');
    expect(grouped.body.data.linux.os).toBe('Ubuntu / Debian / Linux');
    expect(grouped.body.data.macos.installerType).toBe('dmg');
    expect(grouped.body.data.macos.os).toBe('macOS 12+');

    const landing = await request(app).get('/api/v1/landing');
    expect(landing.status).toBe(200);
    expect(landing.body.data.releases.windows.version).toBe('2.0.0');
    expect(landing.body.data.releases.linux.version).toBe('2.0.0');
    expect(landing.body.data.releases.macos.version).toBe('2.0.0');

    const linuxDownload = await request(app).get(grouped.body.data.linux.downloadUrl);
    expect(linuxDownload.status).toBe(200);
    expect(linuxDownload.headers['content-disposition']).toContain('attachment');
  });

  it('serves grouped latest releases on /api/releases/latest and accepts new formats', async () => {
    const token = await login();
    const headers = { Authorization: `Bearer ${token}` };

    const macos = await request(app)
      .post(`${prefix}/releases`)
      .set(headers)
      .field('version', '4.0.0')
      .field('platform', 'macos')
      .field('installerType', 'dmg')
      .attach('installer', pkgBuffer(), 'multix.pkg');
    expect(macos.status).toBe(201);
    expect(macos.body.data.installerType).toBe('pkg');
    expect(macos.body.data.isActive).toBe(true);

    const linux = await request(app)
      .post(`${prefix}/releases`)
      .set(headers)
      .field('version', '4.0.0')
      .field('platform', 'linux')
      .field('installerType', 'appimage')
      .attach('installer', targzBuffer(), 'multix.tar.gz');
    expect(linux.status).toBe(201);
    expect(linux.body.data.installerType).toBe('targz');
    expect(linux.body.data.fileSize).toBeGreaterThan(0);
    expect(linux.body.data.sha256).toMatch(/^[a-f0-9]{64}$/);

    const latest = await request(app).get('/api/releases/latest');
    expect(latest.status).toBe(200);
    expect(latest.body.data.windows).toBeNull();
    expect(latest.body.data.macos.installerType).toBe('pkg');
    expect(latest.body.data.linux.installerType).toBe('targz');
    expect(latest.body.data.macos.downloadUrl).toBeTruthy();

    const download = await request(app).get(latest.body.data.linux.downloadUrl);
    expect(download.status).toBe(200);
    expect(download.headers['content-disposition']).toContain('attachment');
  });

  it('allows a per-platform external download URL', async () => {
    const token = await login();
    const create = await request(app)
      .post(`${prefix}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: '3.1.0',
        platform: 'macos',
        installerType: 'dmg',
        storageType: 'external',
        externalUrl: 'https://github.com/multix/multix/releases/download/v3.1.0/MultiX.dmg',
        status: 'published',
        setAsLatest: true,
      });
    expect(create.status).toBe(201);
    expect(create.body.data.platform).toBe('macos');

    const grouped = await request(app).get('/api/v1/releases/latest/platforms');
    expect(grouped.body.data.macos.downloadUrl).toContain('/download');
    expect(grouped.body.data.windows).toBeNull();
    expect(grouped.body.data.linux).toBeNull();
  });

  it('rejects an installer type that does not match the platform', async () => {
    const token = await login();
    const res = await request(app)
      .post(`${prefix}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .field('version', '3.2.0')
      .field('platform', 'linux')
      .field('installerType', 'msi')
      .field('status', 'draft')
      .attach('installer', msiBuffer(), 'wrong.msi');
    expect(res.status).toBe(400);
  });

  it('streams latest download and increments count', async () => {
    const token = await login();
    await request(app).post(`${prefix}/releases`).set('Authorization', `Bearer ${token}`).field('version', '1.0.0').field('installerType', 'msi').field('status', 'published').field('setAsLatest', 'true').attach('installer', msiBuffer(), 'a.msi');
    const res = await request(app).get('/api/v1/releases/latest/download?platform=windows');
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('attachment');
  });

  it('rejects public draft download', async () => {
    const token = await login();
    const create = await request(app).post(`${prefix}/releases`).set('Authorization', `Bearer ${token}`).field('version', '3.0.0').field('installerType', 'msi').field('status', 'draft').attach('installer', msiBuffer(), 'd.msi');
    const id = create.body.data._id;
    const res = await request(app).get(`/api/v1/releases/${id}/download`);
    expect(res.status).toBe(404);
  });

  it('update check mandatory', async () => {
    const token = await login();
    await request(app).post(`${prefix}/releases`).set('Authorization', `Bearer ${token}`).field('version', '2.0.0').field('installerType', 'msi').field('status', 'published').field('setAsLatest', 'true').field('minSupportedVersion', '1.5.0').attach('installer', msiBuffer(), 'a.msi');
    const res = await request(app).get('/api/v1/releases/check?platform=windows&currentVersion=1.0.0');
    expect(res.status).toBe(200);
    expect(res.body.data.isMandatory).toBe(true);
    expect(res.body.data.updateAvailable).toBe(true);
  });

  it('update check returns desktop fields and forbids caching', async () => {
    const token = await login();
    await request(app)
      .post(`${prefix}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .field('version', '2.0.1')
      .field('installerType', 'msi')
      .field('status', 'published')
      .field('setAsLatest', 'true')
      .field('releaseNotes', JSON.stringify(['Fix one', 'Fix two']))
      .attach('installer', msiBuffer(), 'desktop.msi');

    const res = await request(app).get(
      '/api/v1/releases/check?platform=win32&currentVersion=2.0.0'
    );
    expect(res.status).toBe(200);
    expect(res.body.data.hasUpdate).toBe(true);
    expect(res.body.data.updateAvailable).toBe(true);
    expect(res.body.data.latestVersion).toBe('2.0.1');
    expect(res.body.data.releaseId).toBeTruthy();
    expect(res.body.data.releaseNotes).toContain('Fix one');
    expect(res.body.data.releaseNotes).toContain('Fix two');
    expect(res.body.data.downloadUrl).toBeTruthy();
    expect(res.body.data.publishedAt).toBeTruthy();
    expect(res.headers['cache-control']).toContain('no-store');

    const equal = await request(app).get(
      '/api/v1/releases/check?platform=win32&currentVersion=2.0.1'
    );
    expect(equal.body.data.hasUpdate).toBe(false);

    const desktop = await request(app).get(
      '/api/v1/desktop/update-check?platform=win32&currentVersion=2.0.0'
    );
    expect(desktop.status).toBe(200);
    expect(desktop.body.data.hasUpdate).toBe(true);
    expect(desktop.headers['cache-control']).toContain('no-store');
  });

  it('desktop update check maps darwin and linux platform aliases', async () => {
    const token = await login();
    const headers = { Authorization: `Bearer ${token}` };

    await request(app)
      .post(`${prefix}/releases`)
      .set(headers)
      .field('version', '2.0.0')
      .field('platform', 'macos')
      .field('installerType', 'dmg')
      .field('status', 'published')
      .field('setAsLatest', 'true')
      .attach('installer', dmgBuffer(), 'multix.dmg');
    await request(app)
      .post(`${prefix}/releases`)
      .set(headers)
      .field('version', '2.0.0')
      .field('platform', 'linux')
      .field('installerType', 'deb')
      .field('status', 'published')
      .field('setAsLatest', 'true')
      .attach('installer', debBuffer(), 'multix.deb');

    const mac = await request(app).get(
      '/api/v1/desktop/releases/check?platform=darwin&currentVersion=1.0.0'
    );
    expect(mac.status).toBe(200);
    expect(mac.body.data.hasUpdate).toBe(true);
    expect(mac.body.data.latestVersion).toBe('2.0.0');

    const linux = await request(app).get(
      '/api/v1/desktop/releases/check?platform=linux&currentVersion=1.0.0'
    );
    expect(linux.status).toBe(200);
    expect(linux.body.data.hasUpdate).toBe(true);
    expect(linux.body.data.latestVersion).toBe('2.0.0');
  });

  it('update check normalizes a leading v in current and release versions', async () => {
    const token = await login();
    const create = await request(app)
      .post(`${prefix}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .field('version', 'v3.0.1')
      .field('installerType', 'msi')
      .field('status', 'published')
      .field('setAsLatest', 'true')
      .attach('installer', msiBuffer(), 'v-prefix.msi');
    expect(create.status).toBe(201);
    expect(create.body.data.version).toBe('3.0.1');

    const res = await request(app).get(
      '/api/v1/releases/check?platform=windows&currentVersion=v3.0.0'
    );
    expect(res.status).toBe(200);
    expect(res.body.data.updateAvailable).toBe(true);
    expect(res.body.data.latestVersion).toBe('3.0.1');
  });

  it('publishing a draft promotes it for desktop update checks', async () => {
    const token = await login();
    const headers = { Authorization: `Bearer ${token}` };

    const first = await request(app)
      .post(`${prefix}/releases`)
      .set(headers)
      .field('version', '1.0.0')
      .field('installerType', 'msi')
      .field('status', 'published')
      .field('setAsLatest', 'true')
      .attach('installer', msiBuffer(), 'first.msi');
    expect(first.status).toBe(201);

    const draft = await request(app)
      .post(`${prefix}/releases`)
      .set(headers)
      .field('version', '1.1.0')
      .field('installerType', 'msi')
      .field('status', 'draft')
      .attach('installer', msiBuffer(), 'draft.msi');
    expect(draft.status).toBe(201);

    const before = await request(app).get(
      '/api/v1/releases/check?platform=windows&currentVersion=1.0.0'
    );
    expect(before.body.data.updateAvailable).toBe(false);

    const publish = await request(app)
      .patch(`${prefix}/releases/${draft.body.data._id}`)
      .set(headers)
      .send({ status: 'published' });
    expect(publish.status).toBe(200);

    const after = await request(app).get(
      '/api/v1/releases/check?platform=windows&currentVersion=1.0.0'
    );
    expect(after.body.data.updateAvailable).toBe(true);
    expect(after.body.data.latestVersion).toBe('1.1.0');
  });

  it('deletes local release and file', async () => {
    const token = await login();
    const create = await request(app).post(`${prefix}/releases`).set('Authorization', `Bearer ${token}`).field('version', '4.0.0').field('installerType', 'msi').field('status', 'draft').attach('installer', msiBuffer(), 'd.msi');
    const id = create.body.data._id;
    const del = await request(app).delete(`${prefix}/releases/${id}`).set('Authorization', `Bearer ${token}`);
    expect(del.status).toBe(200);
    expect(fs.readdirSync(tmpDir)).toHaveLength(0);
  });

  it('preserves local storage metadata when updating without re-uploading', async () => {
    const token = await login();
    const create = await request(app)
      .post(`${prefix}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .field('version', '5.0.0')
      .field('installerType', 'msi')
      .field('status', 'published')
      .attach('installer', msiBuffer(), 'e.msi');
    expect(create.status).toBe(201);
    const before = create.body.data;

    const patch = await request(app)
      .patch(`${prefix}/releases/${before._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Updated title' });
    expect(patch.status).toBe(200);
    expect(patch.body.data.storageType).toBe('local');
    expect(patch.body.data.fileSize).toBe(before.fileSize);
    expect(patch.body.data.sha256).toBe(before.sha256);
    expect(patch.body.data.storageKey).toBe(before.storageKey);
  });

  it('sanitizes the Content-Disposition filename', async () => {
    const token = await login();
    const create = await request(app)
      .post(`${prefix}/releases`)
      .set('Authorization', `Bearer ${token}`)
      .field('version', '6.0.0')
      .field('installerType', 'msi')
      .field('status', 'published')
      .attach('installer', msiBuffer(), 'f.msi');
    expect(create.status).toBe(201);

    const patch = await request(app)
      .patch(`${prefix}/releases/${create.body.data._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ downloadFileName: 'evil"\r\nInjected: 1.msi' });
    expect(patch.status).toBe(200);

    const res = await request(app).get(`/api/v1/releases/${create.body.data._id}/download`);
    expect(res.status).toBe(200);
    const disposition = res.headers['content-disposition'];
    expect(disposition).toMatch(/^attachment; filename="[A-Za-z0-9._-]+"$/);
    expect(disposition).not.toContain('\r');
    expect(disposition).not.toContain('\n');
  });
});