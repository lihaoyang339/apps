import type { Entry } from './studio'
const colors=['#f997a5','#71dcbc','#89b6fe','#efba72','#bfadff','#56cce3']
type Lang=(text:string)=>string
export class Timeline {
  canvas=document.createElement('canvas')
  private controls=document.createElement('div')
  private mode='six'
  private enabled=[true,true,true,true,true,true]
  private buttons:HTMLButtonElement[]=[]
  constructor(private root:HTMLElement,private t:Lang) {
    this.controls.className='chart-controls'
    root.replaceChildren(this.controls,this.canvas)
    this.renderControls()
  }
  renderControls(){
    this.controls.replaceChildren()
    for(const [value,label] of [['six','六轴'],['orientation','姿态']]){
      const b=this.control(this.t(label),this.mode===value)
      b.onclick=()=>{this.mode=value;this.renderControls()}
    }
    this.buttons=[]
    const keys=this.mode==='six'?['AX','AY','AZ','GX','GY','GZ']:['Roll','Pitch','Yaw']
    keys.forEach((key,i)=>{
      const button=this.control(key,this.enabled[i])
      button.className='axis-key';button.style.color=colors[i]
      button.onclick=()=>{this.enabled[i]=!this.enabled[i];button.setAttribute('aria-pressed',String(this.enabled[i]))}
      this.buttons.push(button)
    })
  }
  private control(label:string,active:boolean){
    const b=document.createElement('button');b.textContent=label;b.setAttribute('aria-pressed',String(active))
    this.controls.append(b);return b
  }
  draw(frames:Entry[],start:number,end:number,marker?:number,compare?:Entry[]){
    const {canvas}=this
    if(!canvas.clientWidth)return
    const width=canvas.clientWidth,height=canvas.clientHeight,ratio=Math.min(devicePixelRatio,2)
    if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)){
      canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio)
    }
    const ctx=canvas.getContext('2d')!;ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height)
    const left=43,right=width-16,top=9,bottom=height-21
    const band=bottom-top, span=Math.max(.001,end-start)
    ctx.font='10px ui-monospace';ctx.strokeStyle='#293c4c';ctx.fillStyle='#9aafc1';ctx.lineWidth=1
    for(let i=0;i<=6;i++){
      const x=left+(right-left)*i/6;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke()
      ctx.fillText((start+span*i/6).toFixed(1)+'s',Math.min(x-8,right-20),height-5)
    }
    for(let i=0;i<=4;i++){
      const y=top+band*i/4;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke()
      const label=this.mode==='six'?['+2 g','+1','0','−1','−2 g'][i]:['180°','90°','0°','−90°','−180°'][i]
      ctx.fillText(label,0,y+3)
    }
    if(this.mode==='six')ctx.fillText('GYRO ±500°/s',Math.max(left,right-96),top+12)
    if(!frames.length){ctx.fillStyle='#a1b8cd';ctx.textAlign='center';ctx.fillText(this.t('等待六轴数据'),width/2,height/2);ctx.textAlign='start'}
    ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,band);ctx.clip()
    const plot=(source:Entry[],secondary:boolean)=>{
      const selected=source.filter(f=>f.t>=start&&f.t<=end)
      const step=Math.max(1,Math.floor(selected.length/(width*1.6)))
      for(let axis=0;axis<(this.mode==='six'?6:3);axis++){
        if(!this.enabled[axis]||!selected.length)continue
        ctx.strokeStyle=colors[axis];ctx.globalAlpha=secondary?.48:1;ctx.lineWidth=secondary?1:1.45
        ctx.setLineDash(secondary?[4,4]:[]);ctx.beginPath()
        for(let j=0;j<selected.length;j+=step){
          const f=selected[j],value=this.mode==='orientation'?f.euler[axis]/180:axis<3?f.acceleration[axis]/2:f.gyroscope[axis-3]/500
          const x=left+(f.t-start)/span*(right-left)
          const y=top+band*(.5-.5*Math.min(1,Math.max(-1,value)))
          if(j===0||f.gap)ctx.moveTo(x,y);else ctx.lineTo(x,y)
        }
        ctx.stroke()
      }
    }
    plot(frames,false);if(compare)plot(compare,true)
    if(marker!==undefined){
      const x=left+(marker-start)/span*(right-left)
      ctx.setLineDash([]);ctx.globalAlpha=1;ctx.strokeStyle='#d5edff';ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke()
    }
    ctx.restore()
  }
}
