import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeInstalledSkill, toggleInstalledPlugin, uninstallInstalledPlugin } from '../plugins/ag-forge/lib/extensions-manager.mjs';

test('self-protection blocks disabling or uninstalling ag-forge', async () => {
  await assert.rejects(() => toggleInstalledPlugin({ name: 'ag-forge', enable: false }), /AG Forge/);
  await assert.rejects(() => uninstallInstalledPlugin({ name: 'ag-forge' }), /AG Forge/);
});

test('removeInstalledSkill enforces direct-child whitelist, SKILL.md check, and symlink safety', () => {
  const sbx = mkdtempSync(join(tmpdir(), 'ag-forge-ext-test-'));
  try {
    const userSkillsRoot = join(sbx, '.gemini', 'config', 'skills');
    mkdirSync(userSkillsRoot, { recursive: true });

    // Valid skill removal
    const validSkill = join(userSkillsRoot, 'demo-skill');
    mkdirSync(validSkill, { recursive: true });
    writeFileSync(join(validSkill, 'SKILL.md'), '# demo\n');
    const removed = removeInstalledSkill({ skillPath: validSkill, scope: 'user', home: sbx });
    assert.equal(removed.ok, true);
    assert.equal(removed.wasSymlink, false);
    assert.equal(existsSync(validSkill), false);

    // Missing SKILL.md rejected
    const noSkillMd = join(userSkillsRoot, 'not-a-skill');
    mkdirSync(noSkillMd, { recursive: true });
    assert.throws(() => removeInstalledSkill({ skillPath: noSkillMd, scope: 'user', home: sbx }), /SKILL\.md/);

    // Out-of-bounds directory rejected
    const outsideDir = join(sbx, 'outside');
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(join(outsideDir, 'SKILL.md'), '# outside\n');
    assert.throws(() => removeInstalledSkill({ skillPath: outsideDir, scope: 'user', home: sbx }), /越界/);

    // Builtin/plugin scopes rejected
    assert.throws(() => removeInstalledSkill({ skillPath: validSkill, scope: 'builtin', home: sbx }), /不允许/);

    // Symlink unlinks link only, preserving real source folder
    const linkPath = join(userSkillsRoot, 'linked-skill');
    try {
      symlinkSync(outsideDir, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
      const resLink = removeInstalledSkill({ skillPath: linkPath, scope: 'user', home: sbx });
      assert.equal(resLink.ok, true);
      assert.equal(resLink.wasSymlink, true);
      assert.equal(existsSync(outsideDir), true);
      assert.equal(existsSync(join(outsideDir, 'SKILL.md')), true);
    } catch (err) {
      if (err?.code !== 'EPERM') throw err;
    }
  } finally {
    rmSync(sbx, { recursive: true, force: true });
  }
});
