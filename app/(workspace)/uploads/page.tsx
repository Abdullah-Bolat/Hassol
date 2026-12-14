"use client";

import { useRef, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { CloudUpload, FileText, FileCode2, X, CheckCircle2 } from "lucide-react";

export default function UploadsPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const addFiles = (list: FileList | null) => { if (list) setFiles(old => [...old, ...Array.from(list)]); };
  return <><PageHeader title="Uploadcentrum" description="Voeg factuurdocumenten toe aan je administratie."/>
    <section className="panel upload-panel"><div className="upload-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();addFiles(e.dataTransfer.files);}}>
      <span className="upload-icon"><CloudUpload size={30}/></span><h2>Sleep je facturen hierheen</h2><p>Of selecteer bestanden op je apparaat</p><button className="primary-button" onClick={()=>inputRef.current?.click()}>Bestanden selecteren</button><input ref={inputRef} type="file" multiple accept=".pdf,.xml,.ubl" hidden onChange={e=>addFiles(e.target.files)}/><small>Toegestaan: PDF en UBL/XML · Demo: bestanden blijven lokaal in deze sessie.</small>
    </div></section>
    <section className="panel"><div className="panel-heading"><div><h2>Geselecteerde bestanden</h2><p>{files.length} bestanden klaar voor verwerking</p></div></div>{files.length===0 ? <div className="empty-state"><FileText size={25}/><b>Nog geen bestanden geselecteerd</b><span>Geüploade documenten verschijnen hier.</span></div> : <div className="file-list">{files.map((f,i)=><div className="file-row" key={`${f.name}-${i}`}><span className="file-icon">{f.name.toLowerCase().endsWith(".pdf")?<FileText/>:<FileCode2/>}</span><div><b>{f.name}</b><small>{(f.size/1024).toFixed(1)} KB · Geselecteerd</small></div><CheckCircle2 className="file-check"/><button className="icon-button" onClick={()=>setFiles(old=>old.filter((_,j)=>j!==i))} aria-label="Verwijderen"><X size={17}/></button></div>)}</div>}</section>
  </>;
}
