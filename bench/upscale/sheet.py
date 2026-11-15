import numpy as np, cv2, sys, json
sys.path.insert(0,'.')
from enh import *
SETS='sets'; CACHE='cache'
rows=[('A_480p_x4','480p (x4)',(330,560,150,380)),('D_720p_forte','720p tres compressee',(330,560,150,380)),('E_gros_plan','Gros plan visage',(250,480,150,380)),('G_mouvement_rapide','Mouvement rapide',(330,560,150,380)),('H_faible_lumiere','Faible lumiere',(330,560,150,380)),('I_details','Details (fractale)',(300,530,200,430))]
cols=['Actuel (navigateur)','Netteté HD (rapide)','IA brute (par image)','IA Clips Studio','Verite (source HD)']
def lab(img,txt,h=24):
    img=(np.clip(img,0,1)*255).astype(np.uint8)[:,:,::-1].copy()
    cv2.rectangle(img,(0,0),(img.shape[1],h),(0,0,0),-1); cv2.putText(img,txt,(5,17),cv2.FONT_HERSHEY_SIMPLEX,0.48,(255,255,255),1,cv2.LINE_AA); return img
out=[]
t=12
for name,title,(y0,y1,x0,x1) in rows:
    gt=np.load(f'{SETS}/{name}_gt.npy').astype(np.float32)/255; lr=np.load(f'{SETS}/{name}_lr.npy').astype(np.float32)/255
    H,W=gt.shape[1:3]; tf=Temporal(1.0); pre=[tf(x) for x in lr]
    f=json.load(open(f'{SETS}/{name}.json'))['factor']; sharp=min(0.6,max(0.25,0.25+0.15*(f-1)))
    a=np.clip(resize(lr[t],W,H,k_mitchell),0,1)
    b=cas(upscale_classic(pre[t],W,H),sharp)
    c=np.clip(resize(np.load(f'{CACHE}/{name}_a1_p0.npy')[t].astype(np.float32),W,H),0,1)
    base=upscale_classic(pre[t],W,H); s=np.clip(resize(np.load(f'{CACHE}/{name}_a0.6_p1.npy')[t].astype(np.float32),W,H),0,1)
    d=np.clip(base+0.75*(s-base),0,1)
    ims=[a,b,c,d,gt[t]]
    tiles=[]
    for i,(im,cn) in enumerate(zip(ims,cols)):
        crop=cv2.resize(im[y0:y1,x0:x1],None,fx=1.4,fy=1.4,interpolation=cv2.INTER_NEAREST)
        tiles.append(lab(crop, (title+' | ' if i==0 else '')+cn))
    out.append(np.hstack([np.pad(tl,((2,2),(2,2),(0,0))) for tl in tiles]))
sheet=np.vstack(out); cv2.imwrite('comparaison.jpg',sheet,[cv2.IMWRITE_JPEG_QUALITY,92]); print(sheet.shape)
