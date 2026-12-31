import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Quat } from './protocol'

const skin = new T.MeshStandardMaterial({color:0xe2a389,roughness:.71,metalness:0,vertexColors:true})
const jointMaterial=new T.MeshStandardMaterial({color:0xe3a084,roughness:.79})
const nail=new T.MeshStandardMaterial({color:0xeebcad,roughness:.42})
const band=new T.MeshStandardMaterial({color:0x252e36,roughness:.78})
const metal=new T.MeshStandardMaterial({color:0x4e5b68,metalness:.70,roughness:.39})
const glass=new T.MeshStandardMaterial({color:0x111e2c,roughness:.22,metalness:.33})
const boneMaterial=new T.MeshStandardMaterial({color:0xa8dce9,roughness:.43})
const jointBoneMaterial=new T.MeshStandardMaterial({color:0x4da2be,roughness:.46})
const sphere=new T.SphereGeometry(1,20,14)
type Profile = [number,number,number,number?,number?]

function volume(profile:Profile[], material=skin) {
  const curve = new T.CatmullRomCurve3(profile.map(p=>new T.Vector3(p[0],p[1],p[2])),false,'centripetal')
  const center = new T.CatmullRomCurve3(profile.map(p=>new T.Vector3(p[0],p[3]||0,p[4]||0)),false,'centripetal')
  const radial=32, rings=Math.max(20,profile.length*6)
  const position:number[]=[], color:number[]=[], index:number[]=[]
  for(let i=0;i<=rings;i++){
    const u=i/rings, p=curve.getPoint(u), c=center.getPoint(u)
    for(let j=0;j<=radial;j++){
      const phi=2*Math.PI*j/radial
      position.push(p.x,c.y+Math.max(.002,p.y)*Math.cos(phi),c.z+Math.max(.002,p.z)*Math.sin(phi))
      const m=.84+.13*Math.cos(phi)+.025*Math.sin(u*12+phi*2)
      color.push(m, m*.96, m*.93)
      if(i<rings&&j<radial){
        const a=i*(radial+1)+j,b=a+radial+1
        index.push(a,a+1,b,a+1,b+1,b)
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(position,3))
  g.setAttribute('color',new T.Float32BufferAttribute(color,3))
  g.setIndex(index);g.computeVertexNormals()
  const mesh=new T.Mesh(g,material);mesh.castShadow=true;mesh.receiveShadow=true
  return mesh
}
function ellipsoid(material:any,pos:number[],size:number[]){
  const m=new T.Mesh(sphere,material);m.position.set(pos[0],pos[1],pos[2]);m.scale.set(size[0],size[1],size[2])
  m.castShadow=true;m.receiveShadow=true
  return m
}
function box(size:number[],at:number[],m:any){
  const mesh=new T.Mesh(new T.BoxGeometry(size[0],size[1],size[2]),m)
  mesh.position.set(at[0],at[1],at[2]);mesh.castShadow=true
  return mesh
}
function boneBetween(parent:any,start:number[],end:number[],r:number) {
  const a=new T.Vector3(...start),b=new T.Vector3(...end)
  const mesh=new T.Mesh(new T.CylinderGeometry(r*.75,r,a.distanceTo(b),12),boneMaterial)
  mesh.position.copy(a).lerp(b,.5);mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.sub(a).normalize())
  parent.add(mesh,ellipsoid(jointBoneMaterial,start,[r*1.32,r*1.32,r*1.32]))
}
function createArm(){
  const base=new T.Group(), shoulder=new T.Bone(), upper=new T.Bone(), elbow=new T.Bone(),
    forearm=new T.Bone(), wrist=new T.Bone(), hand=new T.Bone()
  shoulder.position.set(-2.31,.47,0)
  upper.rotation.z=-.28;elbow.position.x=1.74; elbow.rotation.z=.32
  wrist.position.x=1.7
  base.add(shoulder);shoulder.add(upper);upper.add(elbow);elbow.add(forearm);forearm.add(wrist);wrist.add(hand)
  const skinGroups:T.Object3D[]=[new T.Group(),new T.Group(),new T.Group()]
  upper.add(skinGroups[0]);forearm.add(skinGroups[1]);hand.add(skinGroups[2])
  skinGroups[0].add(volume([[-.38,.019,.019],[-.22,.35,.28],[.08,.41,.34,.035],[.44,.405,.32,.05],
    [.83,.33,.27,.04],[1.20,.26,.22],[1.57,.205,.19],[1.75,.202,.18],[1.85,.01,.01]]))
  skinGroups[1].add(volume([[-.13,.02,.025],[-.02,.201,.184],[.2,.255,.235,.018],
    [.48,.257,.228,.018],[.83,.20,.182],[1.15,.161,.146],[1.46,.119,.128],[1.70,.103,.117],[1.79,.05,.06]]))
  skinGroups[2].add(volume([[-.14,.082,.109],[-.025,.102,.125],[.16,.113,.164],[.34,.104,.205,0,.013],
    [.61,.086,.208,0,.020],[.72,.069,.177],[.78,.018,.064]]))
  const bridge=volume([[-.21,.105,.122],[-.13,.109,.123],[-.045,.108,.126],
    [.045,.113,.143],[.15,.114,.165]])
  const geometry=bridge.geometry, vertices=geometry.getAttribute('position')
  const indices=new Uint16Array(vertices.count*4), weights=new Float32Array(vertices.count*4)
  for(let i=0;i<vertices.count;i++){
    const amount=T.MathUtils.smoothstep(vertices.getX(i),-.20,.15)
    indices[i*4+1]=1;weights[i*4]=1-amount;weights[i*4+1]=amount
  }
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4))
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4))
  base.updateMatrixWorld(true)
  geometry.applyMatrix4(wrist.matrixWorld)
  const wristSkin=new T.SkinnedMesh(geometry,skin)
  wristSkin.frustumCulled=false;wristSkin.castShadow=true;wristSkin.receiveShadow=true
  base.add(wristSkin);wristSkin.bind(new T.Skeleton([forearm,wrist]),base.matrixWorld.clone())
  skinGroups.push(wristSkin)
  const layers=[new T.Group(),new T.Group(),new T.Group()]
  upper.add(layers[0]);forearm.add(layers[1]);hand.add(layers[2])
  boneBetween(layers[0],[-.05,.0,0],[1.72,0,0],.079)
  boneBetween(layers[1],[0,0,-.065],[1.64,0,-.055],.052)
  boneBetween(layers[1],[0,0,.069],[1.64,0,.05],.042)
  layers[2].add(ellipsoid(jointBoneMaterial,[.02,0,0],[.095,.085,.117]))
  const fingers=[
    [.64,.16,.69,.20,.038], [.69,.054,.79,.065,.043], [.67,-.057,.73,-.061,.041],
    [.59,-.156,.56,-.164,.035]
  ]
  for(const [x,z,length,end,r] of fingers){
    const f=new T.Bone();f.position.set(x,-.011,z);f.rotation.y=(z-end)*.66
    hand.add(f)
    const flesh=volume([[0,.024,r],[.11,r*1.12,r*1.16],[length*.42,r*.96,r*.94],
      [length*.51,r*.93,r*.95,-.011],[length*.75,r*.78,r*.84,-.034],[length*.93,r*.68,r*.73,-.051],
      [length,r*.12,r*.21,-.051]])
    const plate=ellipsoid(nail,[length*.84,r*.45-.040,0],[length*.12,.006,r*.60])
    f.add(flesh,plate)
    skinGroups.push(f)
    const metacarpal=new T.Group();layers[2].add(metacarpal)
    boneBetween(metacarpal,[.12,0,z*.53],[x,0,z],r*.40)
    for(let j=0;j<3;j++)boneBetween(metacarpal,[x+length*j/3,-.035*j/3,z],[x+length*(j+1)/3,-.035*(j+1)/3,z],r*.37)
  }
  const thumb=new T.Group();thumb.position.set(.15,-.025,.15);thumb.rotation.y=-.70;thumb.rotation.z=-.2
  thumb.add(volume([[0,.048,.056],[.13,.067,.065],[.3,.053,.051],[.49,.045,.045],[.59,.019,.031]]),
    ellipsoid(nail,[.49,.045,0],[.062,.007,.030]))
  hand.add(thumb);skinGroups.push(thumb)
  boneBetween(layers[2],[.14,0,.082],[.44,-.06,.336],.027)
  boneBetween(layers[2],[.44,-.06,.336],[.63,-.095,.50],.023)
  const watch=new T.Group();watch.position.set(-.12,0,0);wrist.add(watch)
  const strap=new T.Mesh(new T.TorusGeometry(.135,.035,10,40),band)
  strap.rotation.y=Math.PI/2;strap.scale.z=2.6;strap.scale.y=1.07
  watch.add(strap,box([.28,.07,.31],[0,.124,0],metal),box([.243,.008,.262],[0,.163,0],glass),
    box([.065,.025,.038],[.074,.121,.166],metal))
  const displayCanvas=document.createElement('canvas');displayCanvas.width=128;displayCanvas.height=128
  const ctx=displayCanvas.getContext('2d')!;ctx.fillStyle='#111e2c';ctx.fillRect(0,0,128,128)
  ctx.strokeStyle='#47d7c2';ctx.lineWidth=7;ctx.beginPath();ctx.arc(64,64,35,-1.7,3.1);ctx.stroke()
  ctx.fillStyle='#d2eee9';ctx.font='bold 17px monospace';ctx.textAlign='center';ctx.fillText('IMU',64,70)
  const texture=new T.CanvasTexture(displayCanvas);texture.colorSpace=T.SRGBColorSpace
  const screen=new T.Mesh(new T.PlaneGeometry(.235,.248),new T.MeshBasicMaterial({map:texture}))
  screen.rotation.x=-Math.PI/2;screen.position.y=.169;watch.add(screen)
  const marker=new T.AxesHelper(.37);marker.position.y=.21;wrist.add(marker);marker.visible=false
  return {base,forearm,wrist,skinGroups,layers,watch,marker,tip:new T.Vector3(1.36,0,0)}
}
export class ArmViewport {
  readonly model=createArm()
  private scene=new T.Scene()
  private camera=new T.PerspectiveCamera(37,1,.03,80)
  private renderer=new T.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'})
  private controls:OrbitControls
  private target=new T.Quaternion()
  private modelQ=new T.Quaternion()
  private frameAt=0
  private samplePose=new T.Quaternion()
  private spin=new T.Quaternion()
  private swing=new T.Quaternion()
  private spinInv=new T.Quaternion()
  private rotationAxis=new T.Vector3()
  private points=new Float32Array(360)
  private trailLine:any
  private trailCount=0
  private trailAt=0
  private point=new T.Vector3()
  private trailVisible=false
  private smoothing=.045
  private sensitivity=1
  fps=0
  constructor(private host:HTMLElement){
    const r=this.renderer
    r.outputColorSpace=T.SRGBColorSpace;r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.1
    r.setPixelRatio(Math.min(devicePixelRatio,1.8));r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap
    host.append(r.domElement)
    this.scene.add(new T.HemisphereLight(0xc4d9ec,0x40372f,2.1))
    const key=new T.DirectionalLight(0xffe4d6,3.0);key.position.set(-2,4,3);key.castShadow=true
    key.shadow.mapSize.set(1024,1024);key.shadow.normalBias=.018
    key.shadow.camera.left=-4;key.shadow.camera.right=4;key.shadow.camera.top=3;key.shadow.camera.bottom=-3
    const rim=new T.DirectionalLight(0x7cbcf2,2.3);rim.position.set(1,1,-3)
    const fill=new T.DirectionalLight(0xb6b2ab,.65);fill.position.set(0,-1,2)
    this.scene.add(key,rim,fill,this.model.base)
    const grid = new T.GridHelper(14,42,0x264858,0x263743)
    grid.position.y=-.62;grid.material.transparent=true;grid.material.opacity=.48;this.scene.add(grid)
    const floor=new T.Mesh(new T.PlaneGeometry(32,32),new T.ShadowMaterial({opacity:.24}))
    floor.rotation.x=-Math.PI/2;floor.position.y=-.614;floor.receiveShadow=true;this.scene.add(floor)
    const history=new T.BufferGeometry()
    history.setAttribute('position',new T.BufferAttribute(this.points,3).setUsage(T.DynamicDrawUsage))
    history.setDrawRange(0,0)
    this.trailLine=new T.Line(history,new T.LineBasicMaterial({color:0x76d9d2,transparent:true,opacity:.65}))
    this.trailLine.frustumCulled=false;this.scene.add(this.trailLine)
    this.controls=new OrbitControls(this.camera,r.domElement)
    this.controls.enableDamping=true;this.controls.minDistance=2.8;this.controls.maxDistance=15
    this.view('orbit')
    new ResizeObserver(()=>{const w=host.clientWidth,h=host.clientHeight;if(w&&h){r.setSize(w,h);this.camera.aspect=w/h;this.camera.updateProjectionMatrix()}}).observe(host)
    requestAnimationFrame(this.animate)
    this.skeleton(false)
  }
  pose([w,x,y,z]:Quat){this.target.set(x,z,-y,w).normalize()}
  view(name:string){
    const views:Record<string,[number,number,number]>={front:[0,1,7.7],side:[7.4,1.0,1.02],top:[.01,7.7,.04],orbit:[.42,4.7,5.52]}
    this.camera.position.set(...views[name]||views.orbit)
    this.controls.target.set(.29,.05,0);this.controls.update()
  }
  skeleton(show:boolean){this.model.layers.forEach(x=>x.visible=show);this.model.skinGroups.forEach(x=>x.visible=!show)}
  trail(show:boolean){this.trailVisible=show;this.trailLine.visible=show;if(!show)this.clearTrail()}
  clearTrail(){this.trailCount=0;this.trailLine.geometry.setDrawRange(0,0)}
  configure(smoothing:number,sensitivity:number,quality:string,size:number,axes:boolean){
    this.smoothing=smoothing/1000;this.sensitivity=sensitivity
    const r=this.renderer;r.setPixelRatio(quality==='high'?Math.min(devicePixelRatio,1.8):1)
    r.shadowMap.enabled=quality==='high';r.setSize(this.host.clientWidth,this.host.clientHeight)
    this.model.base.scale.setScalar(size);this.model.marker.visible=axes
  }
  private animate=(now:number)=>{
    const dt=this.frameAt?Math.min(.1,(now-this.frameAt)/1000):.016
    this.frameAt=now;this.fps=this.fps*.93+.07/Math.max(.001,dt)
    this.samplePose.identity().slerp(this.target,this.sensitivity)
    this.modelQ.slerp(this.samplePose,1-Math.exp(-dt/Math.max(.004,this.smoothing)))
    this.spin.set(this.modelQ.x,0,0,this.modelQ.w)
    if(this.spin.lengthSq()<1e-8)this.spin.identity()
    this.spin.normalize()
    this.spinInv.copy(this.spin).invert()
    this.swing.copy(this.spinInv).multiply(this.modelQ)
    const signed=this.swing.w<0?-1:1
    const angle=2*Math.acos(Math.min(1,Math.abs(this.swing.w)))
    if(angle>1.40){
      this.rotationAxis.set(this.swing.x* signed,this.swing.y* signed,this.swing.z* signed).normalize()
      this.swing.setFromAxisAngle(this.rotationAxis,1.40)
    }
    this.model.forearm.quaternion.copy(this.spin)
    this.model.wrist.quaternion.copy(this.swing)
    if(this.trailVisible && now-this.trailAt>55){
      this.trailAt=now
      this.point.copy(this.model.tip);this.model.wrist.localToWorld(this.point)
      const i=Math.min(119,this.trailCount)
      if(this.trailCount>=120)this.points.copyWithin(0,3)
      this.points.set([this.point.x,this.point.y,this.point.z],i*3)
      this.trailCount=Math.min(120,this.trailCount+1)
      this.trailLine.geometry.attributes.position.needsUpdate=true
      this.trailLine.geometry.setDrawRange(0,this.trailCount)
    }
    this.controls.update();this.renderer.render(this.scene,this.camera)
    requestAnimationFrame(this.animate)
  }
}
