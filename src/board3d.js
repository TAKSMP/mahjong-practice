/* Native WebGL renderer. The DOM remains the authoritative hit-test and accessibility layer.
   The renderer never changes Mahjong rules, turn decisions or tile IDs. */
const VERT=`attribute vec3 aPos;attribute vec3 aNormal;attribute vec4 aColor;attribute vec2 aUV;
uniform vec2 uSize;uniform float uDistance;varying vec3 vN;varying vec4 vC;varying vec2 vUV;varying vec2 vScreen;
void main(){float w=1.0-aPos.z/uDistance;gl_Position=vec4(2.0*aPos.x/uSize.x,2.0*aPos.y/uSize.y,-aPos.z/uDistance,w);vN=aNormal;vC=aColor;vUV=aUV;vScreen=vec2(aPos.x/uSize.x,-aPos.y/uSize.y)/w;}`;
const FRAG=`precision mediump float;uniform sampler2D uAtlas;varying vec3 vN;varying vec4 vC;varying vec2 vUV;varying vec2 vScreen;
void main(){vec3 n=normalize(vN);float light=.67+.33*max(0.,dot(n,normalize(vec3(-.35,.65,1.))));vec4 tex=texture2D(uAtlas,vUV);vec3 col=vC.rgb*tex.rgb*light;if(distance(vC.rgb,vec3(.14,.27,.48))<.001){float k=clamp(1.-length((vScreen-vec2(0.,-.16))*vec2(1.4,.9)),0.,1.);col=mix(vec3(.078,.145,.28),vec3(.20,.35,.54),k);}gl_FragColor=vec4(col,vC.a);}`;
const WHITE=[.978,.978], C=(r,g,b,a=1)=>[r,g,b,a], ivory=C(.995,.99,.975), amber=C(.99,.62,.13), amberDark=C(.76,.43,.085), black=C(.025,.032,.047), skin=C(.94,.72,.61), skinLight=C(.99,.79,.70);
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),lerp=(a,b,t)=>a+(b-a)*t, mix=(a,b,t)=>a.map((x,i)=>lerp(x,b[i],t)), ease=t=>t*t*(3-2*t);
const add=(a,b)=>a.map((v,i)=>v+b[i]),sub=(a,b)=>a.map((v,i)=>v-b[i]),mul=(a,n)=>a.map(v=>v*n),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],unit=a=>mul(a,1/(Math.hypot(...a)||1));
// V5: all table objects share a single physical plane and one perspective camera.
const NX=unit([0,1.309,1]), FAR=[0,NX[2],-NX[1]], EAST=[1,0,0];
const localAxes=seat=>[[EAST,FAR],[FAR,mul(EAST,-1)],[mul(EAST,-1),mul(FAR,-1)],[mul(FAR,-1),EAST]][seat];
function screenOf(scene,p){let k=1-p[2]/scene.dist;return [scene.w/2+p[0]/k,scene.h/2-p[1]/k]}
function onPlane(scene,x,y,lift=0){const ray=[x-scene.w/2,scene.h/2-y,-scene.dist],eye=[0,0,scene.dist];const plane=[0,0,-scene.h*.12];const t=(dot(NX,sub(plane,eye))+lift)/dot(NX,ray);return add(eye,mul(ray,t));}
function qfrom(u,v,n){const m00=u[0],m01=v[0],m02=n[0],m10=u[1],m11=v[1],m12=n[1],m20=u[2],m21=v[2],m22=n[2],tr=m00+m11+m22;let q;if(tr>0){let s=Math.sqrt(tr+1)*2;q=[(m21-m12)/s,(m02-m20)/s,(m10-m01)/s,s/4]}else if(m00>m11&&m00>m22){let s=Math.sqrt(1+m00-m11-m22)*2;q=[s/4,(m01+m10)/s,(m02+m20)/s,(m21-m12)/s]}else if(m11>m22){let s=Math.sqrt(1+m11-m00-m22)*2;q=[(m01+m10)/s,s/4,(m12+m21)/s,(m02-m20)/s]}else{let s=Math.sqrt(1+m22-m00-m11)*2;q=[(m02+m20)/s,(m12+m21)/s,s/4,(m10-m01)/s]}return unit(q)}
function qrotate(q,p){let v=q.slice(0,3),t=mul(cross(v,p),2);return add(p,add(mul(t,q[3]),cross(v,t)))}
function qmix(a,b,t){if(dot(a,b)<0)b=mul(b,-1);return unit(mix(a,b,t))}
function geo(c,u,v,w,h,d){return {c,q:qfrom(u,v,unit(cross(u,v))),w,h,d}}
function mixGeo(a,b,t){return {c:mix(a.c,b.c,t),q:qmix(a.q,b.q,t),w:lerp(a.w,b.w,t),h:lerp(a.h,b.h,t),d:lerp(a.d,b.d,t)}}
function preparePose(scene,m){let w=scene.w,h=scene.h;let [u,v]=localAxes(m.seat);let tw=h*.057,tl=tw*1.43,td=tw*.48;
 // The face-down standing rack uses an upright axis normal to the felt, NOT a screen-space rotation.
 if(m.role==='rack'){
   let rackU=m.seat===1?mul(FAR,-1):m.seat===3?FAR:EAST;
   let base=onPlane(scene,[0,.806,.55,.212][m.seat]*w,[0,.46,.073,.34][m.seat]*h);
   let rw=h*(m.seat===2?.051:.061), rh=h*(m.seat===2?.075:.082), rd=rw*.61;
   let count=m.count||13,step=rw*(m.seat===2?1.035:1.075);let pos=m.drawn?(-(count-1)/2-1.55)*step:(m.index-(count-1)/2)*step;
   // Right row runs from far to near, left row from near to far; same physical table axis.
   base=add(base,mul(rackU,pos));
   // A small outward lean exposes the orange back and pale top, as in the reference.
   let inward=unit(cross(rackU,NX)),lean=m.seat===2?0:24*Math.PI/180;
   let up=add(mul(NX,Math.cos(lean)),mul(inward,-Math.sin(lean)));
   // The lowest beveled corner must touch the felt even while tilted.
   m.geometry=geo(add(base,mul(up,rh/2)),rackU,up,rw,rh,rd);
   // Find the actual lowest corner of the beveled mesh, not the projected bounding box.
   let g=m.geometry,a=rw/2,b=rh/2,e=Math.min(a,b)*.075,min=Infinity;
   for(let [aa,bb,z] of [[a-e,b-e,rd*.45],[a,b,rd*.25],[a,b,-rd*.19],[a-e*.5,b-e*.5,-rd*.55]])for(let x of [-aa,aa])for(let y of [-bb,bb])min=Math.min(min,dot(NX,qrotate(g.q,[x,y,z])));
   g.c=add(g.c,mul(NX,-dot(NX,sub(g.c,base))-min));
 }else if(m.role==='river'){
   let center=onPlane(scene,w*.5,h*.395), gap=h*.004;
   let edge=m.seat===0?onPlane(scene,w*.5,h*(.395+.105)):m.seat===2?onPlane(scene,w*.5,h*(.395-.105)):onPlane(scene,w*.5+(m.seat===1?1:-1)*h*.145,h*.395);
   let out=mul(v,-1), margin=dot(sub(edge,center),out)+tl/2+gap+(m.seat===0?h*.021:m.seat%2?h*.005:0);
   let along=((-3+(m.column||0))*tw)+(m.side?tl:tw)/2+(m.beforeSide||0)*(tl-tw)+((m.column||0)-2.5)*gap;
   let base=add(center,add(mul(u,along),mul(out,margin+(m.row||0)*(tl+gap))));
   if(m.side){let temp=u;u=mul(v,-1);v=temp}
   m.geometry=geo(add(base,mul(NX,td*.55)),u,v,tw,tl,td);
 }else if(m.role==='meld'){
   let base=onPlane(scene,m.x,m.y,td*.55);if(m.side){let temp=u;u=mul(v,-1);v=temp}
   // Meld tiles are flat on the felt too (including called/sideways tiles).
   let sc=1-base[2]/scene.dist;let mw=Math.min(tw,m.w*sc);m.geometry=geo(base,u,v,mw,mw*1.43,mw*.48);
 }else{
   // Keep the player's large, touch-aligned hand in its original presentation plane.
   let sc=1-m.z/scene.dist,ca=Math.cos(m.angle),sa=Math.sin(m.angle),ct=Math.cos(m.tilt),st=Math.sin(m.tilt);
   m.geometry=geo(scene.point(m.x,m.y,m.z),[ca,sa,0],[-sa*ct,ca*ct,st],m.w*sc,m.h*sc/Math.max(.5,ct),m.w*sc*.44);
 }
 let p=screenOf(scene,m.geometry.c);m.x=p[0];m.y=p[1];m.z=m.geometry.c[2];return m;
}
function shader(gl,type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s}
function compile(gl){const p=gl.createProgram();gl.attachShader(p,shader(gl,gl.VERTEX_SHADER,VERT));gl.attachShader(p,shader(gl,gl.FRAGMENT_SHADER,FRAG));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p}
const textureIndex=(k,red)=>red&&[4,13,22].includes(k)?34+[4,13,22].indexOf(k):k;
function uvFor(index){if(index==null||index<0||index>36)return null;const x=index%8*128,y=Math.floor(index/8)*192;return [[(x+1)/1024,(y+191)/1024],[(x+127)/1024,(y+191)/1024],[(x+127)/1024,(y+1)/1024],[(x+1)/1024,(y+1)/1024]]}
class Scene {
 constructor(gl,atlas){this.gl=gl;if(!gl){this.arr=[];this.faces=[];return;}this.p=compile(gl);this.buffer=gl.createBuffer();this.tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,atlas);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.generateMipmap(gl.TEXTURE_2D);gl.useProgram(this.p);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.CULL_FACE);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);this.arr=[];}
 resize(w,h,dpr){this.w=w;this.h=h;this.dist=h*2.5;const c=this.gl.canvas;const pw=Math.round(w*dpr),ph=Math.round(h*dpr);if(c.width!==pw||c.height!==ph){c.width=pw;c.height=ph}this.gl.viewport(0,0,this.gl.drawingBufferWidth,this.gl.drawingBufferHeight);}
 point(x,y,z){let s=1-z/this.dist;return [(x-this.w/2)*s,(this.h/2-y)*s,z]}
 tri(a,b,c,col,uv=null,normal=null){uv=uv||[WHITE,WHITE,WHITE];let n=normal||unit(cross(sub(b,a),sub(c,a)));for(let i=0;i<3;i++)this.arr.push(...[a,b,c][i],...n,...col,...uv[i]);}
 quad(a,b,c,d,col,uv=null,n=null){const q=uv||[WHITE,WHITE,WHITE,WHITE];this.tri(a,b,c,col,[q[0],q[1],q[2]],n);this.tri(a,c,d,col,[q[0],q[2],q[3]],n)}
 polygon(coords,lift,col){const p=coords.map(([x,y])=>onPlane(this,x*this.w,y*this.h,lift));this.quad(...p,col,null,NX);}
 board(){this.layer=0;const w=this.w,h=this.h;let outer=[[0,1],[1,1],[.805,0],[.195,0]],inner=[[.035,1],[.965,1],[.772,0],[.228,0]];this.polygon(outer,-1,C(.38,.19,.12));
 for(let i=0;i<8;i++){let t=i/8,t2=(i+1)/8;let c=C(.33+.018*(i%3),.155+.009*(i%3),.099+.006*(i%3));this.polygon([[lerp(0,.035,t),1],[lerp(0,.035,t2),1],[lerp(.195,.228,t2),0],[lerp(.195,.228,t),0]],0,c);this.polygon([[lerp(1,.965,t2),1],[lerp(1,.965,t),1],[lerp(.805,.772,t),0],[lerp(.805,.772,t2),0]],0,c)}
 this.polygon(inner,0,C(.14,.27,.48));this.layer=1;
 const line=(a,b,c)=>{let p=[a[0]*w,a[1]*h],q=[b[0]*w,b[1]*h],dx=q[0]-p[0],dy=q[1]-p[1],n=unit([-dy,dx,0]),d=Math.max(.6,h*.0017),v=(x,y)=>onPlane(this,x,y,.12);this.quad(v(p[0]+n[0]*d,p[1]+n[1]*d),v(p[0]-n[0]*d,p[1]-n[1]*d),v(q[0]-n[0]*d,q[1]-n[1]*d),v(q[0]+n[0]*d,q[1]+n[1]*d),c,null,NX)};let corners=[[.31,.12],[.69,.12],[.76,.78],[.24,.78]];for(let i=0;i<4;i++)line(corners[i],corners[(i+1)%4],C(.08,.16,.30));for(let i=0;i<4;i++)line(corners[i],[[.44,.29],[.56,.29],[.56,.5],[.44,.5]][i],C(.09,.18,.32));this.layer=3;}
 shadow(m){if(m.role==='hand'||!m.geometry)return;let g=m.geometry,origin=[0,0,-this.h*.12],height=dot(sub(g.c,origin),NX),base=sub(g.c,mul(NX,height)),u=qrotate(g.q,[1,0,0]),v=qrotate(g.q,[0,1,0]);let flat=m.role!=='rack',a=g.w*.53,b=flat?g.h*.53:g.d*.62;if(!flat){let foot=sub(g.c,mul(v,g.h/2));base=sub(foot,mul(NX,dot(sub(foot,origin),NX)));}u=unit(sub(u,mul(NX,dot(u,NX))));v=unit(cross(NX,u));if(Math.hypot(...u)<.1)return;this.layer=2;
 // Layered soft contact shadow, exactly on the table plane; no screen-space floating shadow.
 for(let j=3;j>=0;j--){let pad=g.w*(.04+j*.055),c=add(base,add(mul(EAST,g.w*.035+j*.012*g.w),mul(FAR,-g.w*.03)));c=add(c,mul(NX,.2+(3-j)*.025));let aa=a+pad,bb=b+pad;let pts=[add(c,add(mul(u,-aa),mul(v,-bb))),add(c,add(mul(u,aa),mul(v,-bb))),add(c,add(mul(u,aa),mul(v,bb))),add(c,add(mul(u,-aa),mul(v,bb)))];this.quad(...pts,C(.015,.025,.045,[.22,.13,.09,.055][j]),null,NX)}
 if(m.highlight){let c=add(base,mul(NX,.36));for(let j=2;j>=0;j--){let aa=a+g.w*(.09+j*.055),bb=b+g.w*(.09+j*.055);this.quad(add(c,add(mul(u,-aa),mul(v,-bb))),add(c,add(mul(u,aa),mul(v,-bb))),add(c,add(mul(u,aa),mul(v,bb))),add(c,add(mul(u,-aa),mul(v,bb))),C(.34,1,.45,[.25,.10,.055][j]),null,NX)}}this.layer=3;}
 tile(m){const {back,kind,red,dim}=m,g=m.geometry;if(!g)return;if(this.layer!==4)this.shadow(m);let a=g.w/2,b=g.h/2,depth=g.d,e=Math.min(a,b)*.075;const transform=(x,y,z)=>add(g.c,qrotate(g.q,[x,y,z]));const R=(a,b,d)=>[transform(-a,-b,d),transform(a,-b,d),transform(a,b,d),transform(-a,b,d)];let rings=[R(a-e,b-e,depth*.45),R(a,b,depth*.25),R(a,b,-depth*.19),R(a-e*.5,b-e*.5,-depth*.55)];let fc=back?amber:ivory;if(dim)fc=C(.60,.61,.60);const colors=back?[C(.98,.69,.25),amberDark,ivory]:[C(.88,.88,.865),C(.97,.97,.95),amber];this.solid=true;for(let j=0;j<3;j++)for(let i=0;i<4;i++){let k=(i+1)%4;this.quad(rings[j][k],rings[j][i],rings[j+1][i],rings[j+1][k],colors[j]);}const faceNormal=qrotate(g.q,[0,0,1]);
 if(back){this.quad(...rings[0],amber,null,faceNormal);}else if(m.role==='hand'){
 let top=b-e,low=top-b*.115,zz=depth*.45,lb=transform(-a+e,low,zz),rb=transform(a-e,low,zz);
 this.quad(rings[0][0],rings[0][1],rb,lb,fc,uvFor(textureIndex(kind,red)),faceNormal);
 this.quad(lb,rb,rings[0][2],rings[0][3],amber,null,faceNormal);
 }else{this.quad(...rings[0],fc,uvFor(textureIndex(kind,red)),faceNormal);}
 this.quad(rings[3][3],rings[3][2],rings[3][1],rings[3][0],back?ivory:amber);this.solid=false;
 if(m.strong&&m.role==='river'){let [x,y]=screenOf(this,g.c),size=this.h*.010,z=g.c[2]+this.h*.055;let above=y-this.h*.045;this.tri(this.point(x-size,above,z),this.point(x+size,above,z),this.point(x,above+size,z),C(.65,1,.64),null,[0,0,1]);}}


 beginForeground(){this.world=this.arr;this.arr=[];this.layer=4;}
 render(){const g=this.gl;g.disable(g.SCISSOR_TEST);g.depthMask(true);g.viewport(0,0,g.drawingBufferWidth,g.drawingBufferHeight);g.clearColor(.015,.019,.029,1);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);g.useProgram(this.p);g.bindTexture(g.TEXTURE_2D,this.tex);g.uniform1i(g.getUniformLocation(this.p,'uAtlas'),0);g.uniform2f(g.getUniformLocation(this.p,'uSize'),this.w,this.h);g.uniform1f(g.getUniformLocation(this.p,'uDistance'),this.dist);g.bindBuffer(g.ARRAY_BUFFER,this.buffer);let stride=12*4;for(const [n,size,off] of [['aPos',3,0],['aNormal',3,3],['aColor',4,6],['aUV',2,10]]){let loc=g.getAttribLocation(this.p,n);g.enableVertexAttribArray(loc);g.vertexAttribPointer(loc,size,g.FLOAT,false,stride,off*4)}const draw=vertices=>{if(!vertices?.length)return;g.bufferData(g.ARRAY_BUFFER,new Float32Array(vertices),g.DYNAMIC_DRAW);g.drawArrays(g.TRIANGLES,0,vertices.length/12)};
 if(this.world){draw(this.world);g.clear(g.DEPTH_BUFFER_BIT);draw(this.arr);}else draw(this.arr);
 this.world=null;this.arr.length=0;const err=g.getError();if(err!==g.NO_ERROR)throw Error('WebGL render error '+err);}
 dispose(){const g=this.gl;g.deleteTexture(this.tex);g.deleteBuffer(this.buffer);g.deleteProgram(this.p);}
}
/* Canvas software projection uses exactly the same 3D vertices and motion when WebGL is unavailable. */
class SoftwareScene extends Scene {
 constructor(canvas,atlas){super(null,atlas);this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:false});this.atlas=atlas;if(!this.ctx)throw Error('Canvas unavailable');}
 resize(w,h,dpr){this.w=w;this.h=h;this.dist=h*2.5;this.dpr=Math.min(dpr,1.4);let pw=Math.round(w*this.dpr),ph=Math.round(h*this.dpr);if(this.canvas.width!==pw||this.canvas.height!==ph){this.canvas.width=pw;this.canvas.height=ph;}}
 quad(a,b,c,d,col,uv=null,n=null){n=n||unit(cross(sub(b,a),sub(c,a)));this.pushFace([a,b,c,d],col,uv,n)}
 tri(a,b,c,col,uv=null,n=null){n=n||unit(cross(sub(b,a),sub(c,a)));this.pushFace([a,b,c],col,uv,n)}
 pushFace(p,col,uv,n){let center=mul(p.reduce((a,b)=>add(a,b),[0,0,0]),1/p.length);if(this.solid&&dot(n,sub([0,0,this.dist],center))<=0)return;this.faces.push({p,col,uv,n,z:center[2],layer:this.layer||0,order:this.faces.length});}
 beginForeground(){this.layer=4;}
 render(){const ctx=this.ctx,dpr=this.dpr,w=this.w,h=this.h;ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#080b12';ctx.fillRect(0,0,w,h);this.faces.sort((a,b)=>a.layer-b.layer||(a.layer<3?a.order-b.order:a.z-b.z));let light=unit([-.35,.65,1]);
 const path=p=>{ctx.beginPath();ctx.moveTo(...p[0]);for(let i=1;i<p.length;i++)ctx.lineTo(...p[i]);ctx.closePath()};
 const textureTriangle=(p,uv)=>{let [a,b,c]=p,[u,v,q]=uv.map(x=>x.map(t=>t*1024));let sx=v[0]-u[0],sy=v[1]-u[1],tx=q[0]-u[0],ty=q[1]-u[1],det=sx*ty-sy*tx;if(Math.abs(det)<.001)return;let dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1];let A=(dx*ty-ex*sy)/det,B=(dy*ty-ey*sy)/det,Cc=(ex*sx-dx*tx)/det,D=(ey*sx-dy*tx)/det;ctx.save();path(p);ctx.clip();ctx.transform(A,B,Cc,D,a[0]-A*u[0]-Cc*u[1],a[1]-B*u[0]-D*u[1]);ctx.drawImage(this.atlas,0,0);ctx.restore()};
 for(let f of this.faces){let p=f.p.map(x=>screenOf(this,x)),shade=.67+.33*Math.max(0,dot(f.n,light));path(p);let textured=f.uv&&Math.abs(f.uv[0][0]-f.uv[1][0])+Math.abs(f.uv[0][1]-f.uv[1][1])+Math.abs(f.uv[0][0]-f.uv[2][0])+Math.abs(f.uv[0][1]-f.uv[2][1])>.001;
 if(textured){ctx.fillStyle='#f7f6f1';ctx.fill();textureTriangle(p.slice(0,3),f.uv.slice(0,3));if(p.length===4)textureTriangle([p[0],p[2],p[3]],[f.uv[0],f.uv[2],f.uv[3]]);if(shade<.995){path(p);ctx.fillStyle=`rgba(0,0,0,${1-shade})`;ctx.fill()}}
 else{let col=f.col.slice(0,3).map(v=>Math.round(clamp(v*shade*255,0,255)));if(f.col[0]===.14&&f.col[1]===.27&&f.col[2]===.48){let g=ctx.createRadialGradient(w*.5,h*.32,0,w*.5,h*.32,w*.54);g.addColorStop(0,'#34598a');g.addColorStop(.55,'#254776');g.addColorStop(1,'#142b50');ctx.fillStyle=g;}else ctx.fillStyle=`rgba(${col.join(',')},${f.col[3]})`;ctx.fill();if(f.col[3]===1){ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=.28;ctx.stroke()}}}this.faces.length=0;}
 dispose(){}
}

function loadImage(url){return new Promise((ok,no)=>{let im=new Image();im.onload=()=>ok(im);im.onerror=no;im.src=url})}
const poseKeys=['x','y','w','h','z','angle','tilt'];function poseMix(a,b,t){let o={...b};for(let k of poseKeys){let d=b[k]-a[k];if(k==='angle')d=Math.atan2(Math.sin(d),Math.cos(d));o[k]=a[k]+d*t}if(a.geometry&&b.geometry)o.geometry=mixGeo(a.geometry,b.geometry,t);return o}
function seatFor(el){let a=el.closest('.zone,.wide-rack');if(!a)return 0;let match=a.className.match(/(?:zone-r|wide-rack-)([123])/);return match?+match[1]:0}
function readPose(el,rect,i){let body=el.querySelector('.tile-body');if(!body)return null;let r=body.getBoundingClientRect();if(!r.width||!r.height)return null;let rack=el.closest('.wide-rack'),river=el.closest('.river'),hand=el.closest('.hand-area'),seat=seatFor(el),role=river?'river':el.closest('.meld')&&!hand?'meld':rack?'rack':'hand';let angle=river?[0,Math.PI/2,Math.PI,-Math.PI/2][seat]:rack?[0,-69*Math.PI/180,0,69*Math.PI/180][seat]:0;let side=el.classList.contains('tile-side');if(side)angle+=Math.PI/2;let model=el.dataset.modelId??el.dataset.discardId??el.closest('[data-hand-id]')?.dataset.handId;let kind=Number(el.dataset.kind??0),red=el.dataset.red==='true'||el.classList.contains('tile-red');let back=el.classList.contains('tile-back');let row=el.closest('.river-row'),siblings=row?[...row.querySelectorAll(':scope > .tile')]:[],column=siblings.indexOf(el),rackTiles=el.closest('.wide-rack-tiles'),rackSiblings=rackTiles?[...rackTiles.querySelectorAll(':scope > .tile:not(.tile-drawn)')]:[],drawnTile=!!rackTiles&&el.classList.contains('tile-drawn');return {side,row:row?[...row.parentElement.children].indexOf(row):0,column:Math.max(0,column),beforeSide:siblings.slice(0,Math.max(0,column)).filter(t=>t.classList.contains('tile-side')).length,index:Math.max(0,rackSiblings.indexOf(el)),count:rackSiblings.length,drawn:drawnTile,highlight:el.classList.contains('tile-last'),strong:el.classList.contains('tile-last-strong'),id:model==null?role+'-static-'+i:'tile-'+model+(river&&el.classList.contains('tile-dim')?'-called-river':''),stable:model!=null,x:r.left+r.width/2-rect.left,y:r.top+r.height/2-rect.top,w:body.offsetWidth,h:body.offsetHeight,z:river?5:rack?14:45,angle,tilt:(river||role==='meld')?.52:rack?.22:-.16,back,kind,red,dim:el.classList.contains('tile-dim'),seat,role};}

// V5.2: original 2.5D cel-shaded hand rig. Motion reference: 4.3–4.8s, 5.4–5.8s.
// Each point of the closed skin contour is shared by grip and release poses.
// The arm enters the frame as one connected silhouette; no exposed segment joints.
const HAND_OPEN=[[-.53,0],[-.60,-.35],[-.91,-.72],[-1.04,-1.01],[-.91,-1.14],[-.72,-.99],[-.43,-.69],[-.54,-1.22],[-.62,-1.86],[-.58,-2.13],[-.42,-2.19],[-.29,-2.03],[-.22,-1.39],[-.14,-1.35],[-.16,-2.12],[-.08,-2.39],[.08,-2.42],[.20,-2.20],[.22,-1.36],[.30,-1.35],[.33,-2.00],[.43,-2.20],[.57,-2.16],[.64,-1.95],[.58,-1.27],[.67,-1.17],[.77,-1.71],[.89,-1.83],[1.01,-1.75],[1.01,-1.55],[.89,-.98],[.76,-.54],[.55,-.19],[.44,.10]];
const HAND_GRIP=[[-.53,0],[-.64,-.37],[-.87,-.64],[-.99,-.85],[-.93,-1.08],[-.74,-1.23],[-.57,-1.18],[-.59,-1.37],[-.55,-1.57],[-.47,-1.68],[-.32,-1.73],[-.21,-1.71],[-.13,-1.66],[-.06,-1.67],[.00,-1.77],[.10,-1.80],[.23,-1.80],[.35,-1.73],[.39,-1.64],[.44,-1.62],[.49,-1.68],[.59,-1.65],[.69,-1.57],[.76,-1.47],[.77,-1.35],[.81,-1.31],[.89,-1.34],[.98,-1.22],[1.01,-1.08],[.97,-.91],[.86,-.72],[.73,-.44],[.53,-.17],[.44,.10]];
// Side-seat keyframes: a C-shaped thumb/index pinch, followed by long, slightly relaxed fingers.
const SIDE_GRIP=[[-.48,0],[-.56,-.32],[-.78,-.72],[-.88,-1.17],[-.80,-1.58],[-.65,-1.69],[-.49,-1.59],[-.44,-1.39],[-.42,-1.04],[-.28,-.88],[-.04,-.97],[.03,-1.27],[-.06,-1.65],[-.34,-2.00],[-.51,-2.12],[-.47,-2.30],[-.31,-2.34],[-.06,-2.17],[.17,-1.84],[.25,-1.85],[.12,-2.18],[.21,-2.33],[.36,-2.27],[.49,-2.05],[.53,-1.69],[.63,-1.60],[.58,-1.95],[.72,-2.02],[.85,-1.84],[.87,-1.58],[.83,-1.09],[.70,-.54],[.50,-.19],[.43,.10]];
const SIDE_OPEN=[[-.48,0],[-.58,-.35],[-.78,-.74],[-.97,-1.00],[-.88,-1.14],[-.72,-1.06],[-.44,-.78],[-.42,-1.34],[-.50,-1.94],[-.46,-2.16],[-.32,-2.21],[-.22,-2.05],[-.16,-1.55],[-.10,-1.49],[-.10,-2.14],[-.04,-2.40],[.10,-2.43],[.21,-2.24],[.24,-1.54],[.32,-1.51],[.34,-2.03],[.42,-2.22],[.56,-2.20],[.62,-2.02],[.58,-1.46],[.67,-1.40],[.74,-1.79],[.85,-1.94],[.95,-1.87],[.97,-1.68],[.86,-1.10],[.72,-.53],[.52,-.19],[.43,.10]];
const phase=(t,a,b)=>ease(clamp((t-a)/(b-a),0,1));
function discardTravel(t){return phase(t,.12,.61)}
function handPose(scene,seat,from,to,t){
 const h=scene.h,w=scene.w,scale=h*(seat===0?.092:seat===2?.077:.082),travel=discardTravel(t),lift=Math.sin(travel*Math.PI)*h*.075;
 const g=mixGeo(from.geometry,to.geometry,travel);g.c=add(g.c,mul(NX,lift));const contact=screenOf(scene,g.c);
 const out=[0,1,2,3][seat];const entry=seat===0?[from.x+scale*.35,h+scale*2.7]:seat===1?[w+scale*3,to.y-h*.13]:seat===2?[to.x+scale*.6,-scale*3]:[-scale*3,to.y-h*.11];
 let anchor=contact;
 if(t<.12)anchor=mix(entry,screenOf(scene,from.geometry.c),phase(t,0,.12));
 if(t>.73)anchor=mix(screenOf(scene,to.geometry.c),entry,phase(t,.73,1));
 const open=phase(t,.57,.71)*(1-.22*phase(t,.88,1));
 const base=[0,-Math.PI/2,Math.PI,Math.PI/2][out];
 const aim=Math.atan2(anchor[0]-entry[0],-(anchor[1]-entry[1]));
 const delta=Math.atan2(Math.sin(aim-base),Math.cos(aim-base));
 const angle=base+clamp(delta,-.48,.48)*.77+(seat===0?-.07:.04)*(1-open);
 // Anchor the pinch between the thumb and index finger directly to the moving tile.
 // As the fingers open the wrist moves backwards, keeping the fingertips near the tile.
 const anchorLocal=seat%2?[-.48,lerp(-1.52,-2.03,open)]:[-.42,lerp(-1.48,-2.10,open)];
 return {anchor,scale,angle,open,anchorLocal,seat,progress:t};
}
function contourPath(ctx,pts){ctx.beginPath();ctx.moveTo(...pts[0]);for(let i=0;i<pts.length;i++){const a=pts[(i+pts.length-1)%pts.length],b=pts[i],c=pts[(i+1)%pts.length],d=pts[(i+2)%pts.length];let k=.135,span=Math.hypot(c[0]-b[0],c[1]-b[1]),ka=Math.min(k,.38*span/(Math.hypot(c[0]-a[0],c[1]-a[1])||1)),kb=Math.min(k,.38*span/(Math.hypot(d[0]-b[0],d[1]-b[1])||1));ctx.bezierCurveTo(b[0]+(c[0]-a[0])*ka,b[1]+(c[1]-a[1])*ka,c[0]-(d[0]-b[0])*kb,c[1]-(d[1]-b[1])*kb,c[0],c[1]);}ctx.closePath()}
function paintHand(ctx,p,w,h){
 const {anchor,scale,angle,open,anchorLocal,seat}=p;if(!anchor.every(Number.isFinite)||scale<=0)return;
 ctx.save();if(seat===0&&p.progress>.73){ctx.beginPath();ctx.rect(0,0,w,lerp(h,h*.856,phase(p.progress,.73,.84)));ctx.clip();}ctx.translate(...anchor);ctx.rotate(angle);ctx.scale(scale,scale);ctx.translate(-anchorLocal[0],-anchorLocal[1]);
 // The same outline extends past the edge of the screen, with gradual forearm taper.
 const len=Math.hypot(w,h)/scale+4;const grip=seat%2?SIDE_GRIP:HAND_GRIP,release=seat%2?SIDE_OPEN:HAND_OPEN;const points=[[-.74,len],[-.65,3.6],[-.57,1.25],...grip.map((v,i)=>mix(v,release[i],open)),[.52,1.3],[.65,3.6],[.81,len]];
 const skin=ctx.createLinearGradient(-1.05,0,1.05,0);skin.addColorStop(0,'#eab9af');skin.addColorStop(.24,'#f9d8cb');skin.addColorStop(.53,'#ffe5d7');skin.addColorStop(.80,'#fbd7cb');skin.addColorStop(1,'#eab8af');
 contourPath(ctx,points);ctx.fillStyle=skin;ctx.shadowColor='rgba(11,19,36,.25)';ctx.shadowBlur=scale*.16;ctx.shadowOffsetY=scale*.07;ctx.fill();ctx.shadowColor='transparent';ctx.lineJoin='round';ctx.lineWidth=.026;ctx.strokeStyle='#d7a095';ctx.stroke();
 ctx.save();ctx.clip();
 // A soft highlight and wrist shading follow the continuous contour.
 const glow=ctx.createRadialGradient(-.08,-.65,.08,-.08,-.65,1.65);glow.addColorStop(0,'rgba(255,250,242,.65)');glow.addColorStop(1,'rgba(255,250,242,0)');ctx.fillStyle=glow;ctx.fillRect(-1.2,-2.65,2.4,4.7);
 const wrist=ctx.createLinearGradient(-.7,.4,.65,.4);wrist.addColorStop(0,'rgba(171,90,81,.20)');wrist.addColorStop(.45,'rgba(255,255,255,0)');wrist.addColorStop(1,'rgba(178,90,76,.12)');ctx.fillStyle=wrist;ctx.fillRect(-1,0,2,len);
 // Subtle anatomical markings, not mechanical segment seams. Nails fade in on release.
 ctx.lineCap='round';ctx.strokeStyle='rgba(171,91,82,.25)';ctx.lineWidth=.025;
 const crease=(a,b,c)=>{ctx.beginPath();ctx.moveTo(...a);ctx.quadraticCurveTo(...b,...c);ctx.stroke()};
 crease([-.43,-.80],[-.25,-.57],[-.28,-.30]);if(seat%2&&open<.6){crease([-.15,-1.0],[.10,-1.35],[-.15,-1.76]);crease([.29,-1.04],[.47,-1.37],[.47,-1.67]);}
 const nailTips=[[-.43,-2.04],[.02,-2.26],[.48,-2.03],[.89,-1.66]],gripTips=[[-.36,-1.62],[.08,-1.68],[.54,-1.48],[.89,-1.24]];
 for(let i=0;i<4;i++){let a=mix(gripTips[i],nailTips[i],open);ctx.save();ctx.translate(...a);ctx.rotate([-.13,.02,.09,.18][i]);ctx.beginPath();ctx.ellipse(0,0,i===3?.073:.089,.14,0,0,Math.PI*2);ctx.fillStyle=`rgba(255,242,236,${.48*open})`;ctx.fill();ctx.strokeStyle=`rgba(191,113,108,${.16*open})`;ctx.lineWidth=.017;ctx.stroke();ctx.restore()}
 ctx.restore();ctx.restore();
}

// V5.3: draw all tile effects in screen space from the actual projected 3D face.
// ドラ・赤ドラのきらめき：牌の面を、左上から右下へ光の帯が横切る（2秒ごと、0.45秒かけて）
const SHINE_PERIOD=2000,SHINE_SWEEP=450;let SHINE_OFF=false;
function shineProgress(now){const t=now%SHINE_PERIOD;return t<SHINE_SWEEP?t/SHINE_SWEEP:-1}
function paintShine(ctx,pts,now){
 const k=shineProgress(now);if(k<0)return;
 const [p0,p1,,p3]=pts;
 ctx.save();ctx.beginPath();ctx.moveTo(...pts[0]);for(let i=1;i<4;i++)ctx.lineTo(...pts[i]);ctx.closePath();ctx.clip();
 // 牌の面（左上・右上・左下）を単位正方形に対応させ、斜めのグラデーションを描く
 ctx.transform(p1[0]-p0[0],p1[1]-p0[1],p3[0]-p0[0],p3[1]-p0[1],p0[0],p0[1]);
 const g=ctx.createLinearGradient(-1,-1,2,2);
 const c=(-.35+1.7*k+1)/3,w=.24/3,a=Math.min(1,Math.sin(k*Math.PI)*1.25);
 const st=(q,col)=>g.addColorStop(Math.min(1,Math.max(0,q)),col);
 st(c-w*1.6,'rgba(255,255,255,0)');st(c-w*.35,`rgba(255,255,255,${.6*a})`);st(c,`rgba(255,255,255,${.95*a})`);st(c+w*.3,`rgba(255,250,230,${.5*a})`);st(c+w,'rgba(255,255,255,0)');
 st(c+w*1.5,'rgba(255,255,255,0)');st(c+w*1.85,`rgba(255,255,255,${.35*a})`);st(c+w*2.2,'rgba(255,255,255,0)');
 ctx.fillStyle=g;ctx.fillRect(0,0,1,1);ctx.restore();
}
function paintTileEffects(ctx,scene,m,now){
 const g=m.geometry;if(!g||m.back||m.dim&&!m.winFlash)return;
 const a=g.w*.46,b=g.h*.46,z=g.d*.46;
 const pts=[[-a,-b,z],[a,-b,z],[a,b,z],[-a,b,z]].map(p=>screenOf(scene,add(g.c,qrotate(g.q,p))));
 if(!pts.flat().every(Number.isFinite))return;
 const path=()=>{ctx.beginPath();ctx.moveTo(...pts[0]);for(let i=1;i<4;i++)ctx.lineTo(...pts[i]);ctx.closePath()};
 ctx.save();ctx.lineJoin='round';
 if(m.match){path();ctx.fillStyle='rgba(91,194,255,.35)';ctx.fill();ctx.strokeStyle='#8cdcff';ctx.lineWidth=Math.max(1,scene.h*.004);ctx.shadowColor='#57bcff';ctx.shadowBlur=scene.h*.012;ctx.stroke();ctx.shadowBlur=0;}
 // 学習コーチの強調：色＋破線の枠＋角のアイコン（色だけに頼らない）
 if(m.coach){const C={safe:['#3ddc84','✓'],recommend:['#ffe14d','★'],suji:['#4fa8ff','≡'],danger:['#ff4d4d','!'],shape:['#c07bff','◆'],dora:['#ffc21a','●']}[m.coach];if(C){path();ctx.fillStyle=C[0]+'26';ctx.fill();ctx.setLineDash([Math.max(3,scene.h*.012),Math.max(2,scene.h*.006)]);ctx.strokeStyle=C[0];ctx.lineWidth=Math.max(1.6,scene.h*.0055);ctx.shadowColor=C[0];ctx.shadowBlur=scene.h*.01;ctx.stroke();ctx.setLineDash([]);ctx.shadowBlur=0;const top=[...pts].sort((p,q)=>p[1]-q[1]).slice(0,2).sort((p,q)=>p[0]-q[0])[0];const r=Math.max(5,scene.h*.017);ctx.beginPath();ctx.arc(top[0],top[1],r,0,Math.PI*2);ctx.fillStyle=C[0];ctx.fill();ctx.lineWidth=Math.max(1,r*.18);ctx.strokeStyle='#10182a';ctx.stroke();ctx.fillStyle='#10182a';ctx.font=`900 ${Math.round(r*1.35)}px system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(C[1],top[0],top[1]+r*.06);}}
 if(m.dora){path();ctx.strokeStyle='#ffdb70';ctx.lineWidth=Math.max(.8,scene.h*.0028);ctx.shadowColor='#ffbd31';ctx.shadowBlur=scene.h*.014;ctx.stroke();ctx.shadowBlur=0;ctx.save();path();ctx.clip();const [x,y]=pts[2];const r=scene.h*.028;const glow=ctx.createRadialGradient(x,y,0,x,y,r);glow.addColorStop(0,'rgba(255,255,210,.83)');glow.addColorStop(1,'rgba(255,203,55,0)');ctx.fillStyle=glow;ctx.fillRect(x-r,y-r,2*r,2*r);ctx.restore();if(!SHINE_OFF)paintShine(ctx,pts,now);}
 if(m.winFlash){const [x,y]=screenOf(scene,g.c),r=scene.h*.13;ctx.globalAlpha=clamp(Math.sin(clamp(m.flashAge/1050,0,1)*Math.PI)*1.2,0,1);const glow=ctx.createRadialGradient(x,y,0,x,y,r);glow.addColorStop(0,'rgba(255,255,255,.95)');glow.addColorStop(.25,'rgba(115,220,255,.8)');glow.addColorStop(1,'rgba(69,159,255,0)');ctx.fillStyle=glow;ctx.fillRect(x-r,y-r,2*r,2*r);}
 ctx.restore();
}

function installScene(game,atlas){let table=game.querySelector(':scope > .table:not(.aim-view)');if(!table)return null;const canvas=document.createElement('canvas');canvas.className='webgl-board';canvas.setAttribute('aria-hidden','true');let gl=null;try{gl=canvas.getContext('webgl',{alpha:false,antialias:true,preserveDrawingBuffer:false})}catch{}let scene;try{scene=gl?new Scene(gl,atlas):new SoftwareScene(canvas,atlas)}catch(e){console.warn('3D fallback',e);return null}canvas.dataset.renderer=gl?'webgl':'canvas3d';table.prepend(canvas);const handsCanvas=document.createElement('canvas');handsCanvas.className='board3d-hands';handsCanvas.setAttribute('aria-hidden','true');handsCanvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:6;pointer-events:none;display:block;';const handsCtx=handsCanvas.getContext('2d');if(handsCtx)table.append(handsCanvas); /* Keep DOM visible until first complete frame. */ let hasDora=false,raf=0,disposed=false,poses=new Map(),motions=new Map(),last=0,dirty=true,keepUntil=0,rect,flashStart=0;const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');let observer=new MutationObserver(records=>{if(records.some(r=>r.target!==canvas&&r.target!==handsCanvas&&!canvas.contains(r.target))){dirty=true}});observer.observe(game,{subtree:true,childList:true,attributes:true,attributeFilter:['class','data-kind','data-red','data-model-id','data-discard-id','style','data-deal-count','data-fx-dora','data-fx-match','data-fx-win-tiles','data-coach']});const resize=new ResizeObserver(()=>{dirty=true});resize.observe(game);resize.observe(table);resize.observe(canvas);let pointerDirty=()=>{dirty=true};game.addEventListener('pointermove',pointerDirty,{passive:true});game.addEventListener('pointerup',pointerDirty,{passive:true});let resizeFn=()=>{dirty=true};window.addEventListener('resize',resizeFn);function clear(){if(disposed)return;disposed=true;cancelAnimationFrame(raf);observer.disconnect();resize.disconnect();game.removeEventListener('pointermove',pointerDirty);game.removeEventListener('pointerup',pointerDirty);window.removeEventListener('resize',resizeFn);canvas.remove();handsCanvas.remove();game.classList.remove('webgl-active');game.querySelectorAll('[data-board3d-painted]').forEach(el=>el.removeAttribute('data-board3d-painted'));scene.dispose()}
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();clear()},{once:true});
 function frame(now){if(disposed)return;raf=requestAnimationFrame(frame);try{drawFrame(now)}catch(e){console.warn('3D renderer stopped; restored DOM tiles',e);clear()}}
 function drawFrame(now){if(!game.isConnected||!table.isConnected){clear();return}if(document.hidden)return;if(now-last<(motions.size||gl?28:42))return;if(dirty)keepUntil=now+260;SHINE_OFF=reduced.matches;const shining=hasDora&&!SHINE_OFF&&(now%SHINE_PERIOD)<SHINE_SWEEP+90;if(!dirty&&!motions.size&&now>keepUntil&&!shining&&!game.querySelector('.fx-win-intro'))return;last=now;rect=canvas.getBoundingClientRect();if(rect.width<rect.height||!rect.width)return;if(scene.w!==rect.width||scene.h!==rect.height){poses.clear();motions.clear();}scene.resize(rect.width,rect.height,Math.min(2,window.devicePixelRatio||1)); // DOM CSS transitions and touch dragging are sampled continuously.
 const dealing=game.dataset.dealCount!==undefined&&Number(game.dataset.dealCount)<14, doraKinds=new Set((game.dataset.fxDora||'').split(' ').filter(Boolean).map(Number)), matchKind=game.dataset.fxMatch===''||game.dataset.fxMatch===undefined?-1:Number(game.dataset.fxMatch), winIds=new Set((game.dataset.fxWinTiles||'').split(' ').filter(Boolean)), winFlash=!!game.querySelector('.fx-win-intro');if(winFlash&&!flashStart)flashStart=now;if(!winFlash)flashStart=0;const next=new Map(),painted=new Set(),motionScale=game.dataset.motionSpeed==='fast'?.62:game.dataset.motionSpeed==='slow'?1.25:1;[...table.querySelectorAll('.wide-rack .tile,.river .tile'),...game.querySelectorAll('.hand-area .tile')].forEach((el,i)=>{if(dealing&&getComputedStyle(el).visibility==='hidden')return;let m=readPose(el,rect,i);if(m){m.dora=!m.back&&(m.role==='hand'||m.role==='river')&&(m.red||doraKinds.has(m.kind));m.match=!m.back&&m.role==='river'&&m.kind===matchKind;m.coach=!m.back&&(m.role==='hand'||m.role==='river')?(el.closest('[data-coach]')?.dataset.coach||''):'';m.winFlash=winFlash&&winIds.has(el.dataset.discardId??el.dataset.modelId??el.closest('[data-hand-id]')?.dataset.handId);m.flashAge=flashStart?now-flashStart:0;preparePose(scene,m);if(![...m.geometry.c,...m.geometry.q,m.geometry.w,m.geometry.h,m.geometry.d].every(Number.isFinite)||m.geometry.w<=0||m.geometry.h<=0)return;painted.add(el);if(next.has(m.id))m.id+='-'+m.role+'-'+i;next.set(m.id,m)}});
 if(poses.size&&[...poses.values()].some(m=>m.role==='river')&&![...next.values()].some(m=>m.role==='river')){poses.clear();motions.clear();}for(const [id,m] of next){let old=poses.get(id);let existing=motions.get(id);if(!reduced.matches&&dealing&&!old&&(m.role==='rack'||m.role==='hand')){const from={...m,geometry:{...m.geometry,c:add(m.geometry.c,mul(NX,rect.height*.055))}};motions.set(id,{from,to:m,start:now,duration:180,kind:'deal'});}else if(!reduced.matches&&m.stable&&m.role==='river'&&old&&old.role!=='river'){motions.set(id,{from:old,to:m,start:now,duration:640*motionScale,kind:'discard'});}else if(!reduced.matches&&m.stable&&m.role==='rack'&&!old&&poses.size&&!dealing){const from={...m,geometry:{...m.geometry,c:add(m.geometry.c,mul(NX,rect.height*.07))}};motions.set(id,{from,to:m,start:now,duration:300*motionScale,kind:'rackdraw'});}else if(!reduced.matches&&m.stable&&m.role==='rack'&&old?.role==='rack'&&!existing&&Math.hypot(...sub(old.geometry.c,m.geometry.c))>1){const ins=old.drawn&&!m.drawn;motions.set(id,{from:old,to:m,start:now+(ins?380:300)*motionScale,duration:(ins?520:320)*motionScale,kind:ins?'insert':'shift'});}else if(!reduced.matches&&m.stable&&m.role==='river'&&!old&&poses.size&&m.seat!==0){let from={...m,x:[m.x,rect.width*.83,rect.width*.55,rect.width*.17][m.seat],y:[rect.height,rect.height*.45,rect.height*.06,rect.height*.34][m.seat],back:true,role:'rack',z:18,tilt:.02,index:6,count:13};preparePose(scene,from);motions.set(id,{from,to:m,start:now,duration:640*motionScale,kind:'discard'});}else if(!reduced.matches&&m.stable&&m.role==='meld'&&old&&old.role!=='meld'){motions.set(id,{from:old,to:m,start:now,duration:320*motionScale,kind:'meld'});}else if(!reduced.matches&&m.stable&&m.role==='hand'&&!old&&poses.size){let from={...m,geometry:{...m.geometry,c:add(m.geometry.c,[rect.height*.09,rect.height*.11,rect.height*.08])}};motions.set(id,{from,to:m,start:now,duration:210,kind:'draw'});}else if(!reduced.matches&&m.stable&&m.role==='hand'&&old?.role==='hand'&&!existing&&Math.abs(old.x-m.x)>3&&Math.abs(old.y-m.y)<4){motions.set(id,{from:old,to:m,start:now,duration:180,kind:'sort'});}if(existing&&existing.kind==='sort')existing.to=m;}
 poses=next;for(const id of motions.keys())if(!next.has(id))motions.delete(id);scene.board();const foreground=[],handFrames=[],fxFrames=[];for(const [id,m] of next){let anim=motions.get(id);let p=m;if(anim){let t=clamp((now-anim.start)/anim.duration,0,1);if(anim.kind==='discard'){let travel=discardTravel(t);p=poseMix(anim.from,anim.to,travel);p.geometry.c=add(p.geometry.c,mul(NX,Math.sin(travel*Math.PI)*rect.height*.075));let screen=screenOf(scene,p.geometry.c);p.x=screen[0];p.y=screen[1];p.z=p.geometry.c[2];p.back=travel<.24?anim.from.back:m.back;p.highlight=travel>=1&&m.highlight;p.strong=travel>=1&&m.strong;if(t<1){handFrames.push(handPose(scene,m.seat,anim.from,anim.to,t));if(m.seat===0&&travel<1)foreground.push(()=>scene.tile(p));else scene.tile(p);continue}}else{p=poseMix(anim.from,anim.to,ease(t));if(anim.kind==='insert'){p.geometry.c=add(p.geometry.c,mul(NX,Math.sin(Math.min(1,t*1.15)*Math.PI)*rect.height*.06))}}if(t>=1)motions.delete(id)}if(m.role==='hand')foreground.push(()=>scene.tile(p));else scene.tile(p);if(m.coach)p.coach=m.coach;if(p.dora||p.match||p.winFlash||p.coach)fxFrames.push(p)}
 scene.beginForeground();for(const paint of foreground)paint();scene.render();
 if(handsCtx){const dpr=Math.min(2,window.devicePixelRatio||1),pw=Math.round(rect.width*dpr),ph=Math.round(rect.height*dpr);if(handsCanvas.width!==pw||handsCanvas.height!==ph){handsCanvas.width=pw;handsCanvas.height=ph;}handsCtx.setTransform(pw/rect.width,0,0,ph/rect.height,0,0);handsCtx.clearRect(0,0,rect.width,rect.height);hasDora=fxFrames.some(p=>p.dora);for(const p of fxFrames)paintTileEffects(handsCtx,scene,p,now);for(const pose of handFrames)paintHand(handsCtx,pose,rect.width,rect.height);handsCanvas.dataset.activeHands=String(handFrames.length);}
 // Hide only DOM tiles that were actually rendered. Never leave an invisible hand if a pose is missing.
 game.querySelectorAll('[data-board3d-painted]').forEach(el=>{if(!painted.has(el))el.removeAttribute('data-board3d-painted')});
 for(const el of painted)if(!el.hasAttribute('data-board3d-painted'))el.setAttribute('data-board3d-painted','');
 if(!game.classList.contains('webgl-active'))game.classList.add('webgl-active');dirty=false;}
 raf=requestAnimationFrame(frame);return {destroy:clear,table};}
export function startBoard3D(atlasUrl){let stop=false,active=null;let mo;loadImage(atlasUrl).then(atlas=>{if(stop)return;const check=()=>{const game=document.querySelector('.game');const table=game?.querySelector(':scope > .table:not(.aim-view)');if(active&&active.table!==table){active.destroy();active=null}if(game&&table&&!active&&window.matchMedia('(orientation:landscape)').matches){active=installScene(game,atlas);}};let pending=false;const schedule=()=>{if(!pending){pending=true;requestAnimationFrame(()=>{pending=false;check()})}};mo=new MutationObserver(schedule);mo.observe(document.body,{childList:true,subtree:true});window.addEventListener('resize',schedule);check();}).catch(e=>console.warn('Tile texture unavailable; using CSS board.',e));return ()=>{stop=true;mo?.disconnect();active?.destroy()};}
