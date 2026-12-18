import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// A repack that drops the humanoid tags or a facial shape can still render
// a standing character while silently breaking their clothes or expressions.
for (const preset of ['man','woman']) {
  test(preset+' supports the wardrobe, arm targets and animated face',async()=>{
    const bytes=await readFile(new URL('../public/assets/avatar-'+preset+'.glb',import.meta.url));
    assert.equal(bytes.toString('ascii',0,4),'glTF');
    assert.equal(bytes.readUInt32LE(8),bytes.length);
    const data=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
    const joints=new Set(data.skins.flatMap(s=>s.joints.map(i=>data.nodes[i].extras?.humanoidBone)));
    for (const name of ['head','hips','upperChest']) assert.ok(joints.has(name),name);
    for (const side of ['left','right']) {
      for (const joint of ['UpperArm','LowerArm','Hand','UpperLeg','LowerLeg','Foot','IndexProximal']) {
        assert.ok(joints.has(side+joint),side+joint);
      }
    }
    const isHead=p=>data.materials[p.material].name.endsWith('_head');
    const mesh=data.meshes.find(m=>m.primitives.some(isHead));
    const face=mesh.primitives.find(isHead);
    const vertices=data.accessors[face.attributes.POSITION].count;
    for (const name of ['AU_45_Blink','AK_25_JawOpen','AU_12_LipCornerPuller',
      'AU_06_CheekRaiser','AU_02_OuterBrowRaiser','AU_41_LidDroop','AA_VI_13_O']) {
      const index=mesh.extras.targetNames.indexOf(name);
      assert.ok(index>=0,name);
      const positions=data.accessors[face.targets[index].POSITION];
      assert.equal(positions.count,vertices,name);
      assert.ok([...positions.min,...positions.max].some(n=>Math.abs(n)>1e-5),name);
    }
  });
}
