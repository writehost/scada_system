// Shared by the editor and runtime. Only listed scalar fields are readable.
export const fields = {
  eventId:'Идентификатор события', documentId:'ID документа', documentNo:'Номер документа',
  siteCode:'Код склада', 'type.id':'ID формы', 'type.name':'Тип документа',
  'basis.id':'ID основания', 'basis.name':'Основание', 'stage.id':'ID этапа', 'stage.name':'Этап',
  fromStage:'Предыдущий этап', revision:'Ревизия', at:'Дата перехода',
  'line.lineNo':'Номер строки', 'line.itemCode':'Код WMS', 'line.oneCCode':'Код 1С',
  'line.qty':'Количество', 'line.uom':'Единица измерения'
}
export const sample = {
  eventId:'1:123:2', documentId:'123', documentNo:'РЛ-00123', siteCode:'DEMO',
  type:{id:'sale',name:'Реализация'}, basis:{id:'contract',name:'Договор № 15'},
  stage:{id:'final',name:'Закрыто'},fromStage:'review',revision:2,at:'2026-12-20T08:30:00Z',
  lines:[{lineNo:1,itemCode:'W01',oneCCode:'000041',qty:12,uom:'шт'},
         {lineNo:2,itemCode:'W02',oneCCode:'000072',qty:2.5,uom:'кг'}]
}

export function field(key,source='',value='') {
  return {key,kind:'value',source,value,format:'auto',required:source!==''}
}
export function initial() {
  return [field('ИдентификаторСобытия','eventId'),field('Номер','documentNo'),field('Склад','siteCode'),
    {...field('Основание','basis.name'),required:false},
    {key:'Товары',kind:'lines',children:[field('Код','line.oneCCode'),field('Количество','line.qty'),field('Единица','line.uom')]}]
}
const aliases = {номер:'documentNo',склад:'siteCode',единица:'line.uom',идентификаторсобытия:'eventId'}
const norm = v=>v.toLowerCase().replace(/[\s_.-]/g,'')
function checkKey(key) {
  if(typeof key!=='string'||!key.trim()||key.length>120||['__proto__','constructor','prototype'].includes(key))
    throw Error('Недопустимое имя поля')
}
function scalar(v) {
  return v===null || typeof v==='string' || typeof v==='boolean' || Number.isFinite(v)
}

export function importExample(text) {
  if(text.length>100000)throw Error('Пример больше 100 000 символов')
  let data
  try {data=JSON.parse(text)} catch {throw Error('Проверьте синтаксис JSON. Текущая схема сохранена.')}
  function walk(obj,inLine,depth){
    if(depth>8)throw Error('Допустимо до 8 уровней вложенности')
    if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('Ожидается объект JSON')
    return Object.entries(obj).map(([key,v])=>{
      checkKey(key)
      if(Array.isArray(v)){
        if(inLine || v.length!==1)throw Error('В таблице «'+key+'» оставьте один объект как образец строки. Вложенные массивы не поддерживаются.')
        return {key,kind:'lines',children:walk(v[0],true,depth+1)}
      }
      if(!scalar(v))return {key,kind:'object',children:walk(v,inLine,depth+1)}
      const k=norm(key)
      let source=(inLine && k==='код'?'line.oneCCode':Object.hasOwn(aliases,k)?aliases[k]:null)
        ||Object.keys(fields).find(f=>[fields[f],f,f.replace(/^line\./,'')].some(s=>norm(s)===k))
      if(source?.startsWith('line.')&&!inLine)source=''
      // Never retain example values as production constants implicitly.
      return field(key,source||'')
    })
  }
  const result=walk(data,false,1)
  validate(result,false)
  return result
}

export function validate(spec,complete=true){
  let count=0
  function walk(rows,inLine,depth){
    if(depth>8||!Array.isArray(rows))throw Error('Проверьте вложенность схемы')
    if(complete&&!rows.length)throw Error('Добавьте поля в пустой объект или таблицу')
    const keys=new Set()
    for(const row of rows){
      if(++count>150)throw Error('Максимум 150 полей')
      checkKey(row.key)
      if(keys.has(row.key))throw Error('Повторяется поле «'+row.key+'»')
      keys.add(row.key)
      if(row.kind==='lines'||row.kind==='object'){
        if(inLine&&row.kind==='lines')throw Error('Вложенные таблицы не поддерживаются')
        walk(row.children,inLine||row.kind==='lines',depth+1)
        continue
      }
      if(row.kind!=='value'||!['auto','text','number','boolean'].includes(row.format))throw Error('Неверный тип поля')
      if(!row.source&&!complete)continue
      if(row.source==='constant'){
        if(!scalar(row.value))throw Error('Проверьте значение «'+row.key+'»')
      }else if(!Object.hasOwn(fields,row.source)||(!inLine&&row.source.startsWith('line.'))){
        throw Error('Выберите источник для «'+row.key+'»')
      }
    }
  }
  walk(spec,false,1)
}
function convert(v,row,path){
  if(v==null||typeof v==='string'&&!v.trim()){
    if(row.required)throw Error(path+' — нет значения')
    return null
  }
  if(!scalar(v))throw Error(path+' — ожидается простое значение')
  if(row.format==='text')return String(v)
  if(row.format==='number'){
    const num=String(v).trim().replace(',','.')
    if(!/^[+-]?\d+(\.\d+)?$/.test(num)||!Number.isFinite(Number(num)))throw Error(path+' — требуется число')
    return Number(num)
  }
  if(row.format==='boolean'){
    if(['true','1','да'].includes(String(v).toLowerCase()))return true
    if(['false','0','нет'].includes(String(v).toLowerCase()))return false
    throw Error(path+' — требуется логическое значение')
  }
  return v
}

export function mapDocument(spec,doc) {
  validate(spec)
  if(!doc||typeof doc!=='object'||Array.isArray(doc))throw Error('В msg.payload ожидается документ')
  function walk(rows,line,prefix){
    const out={}
    for(const row of rows){
      const path=prefix+row.key
      if(row.kind==='lines'){
        if(!Array.isArray(doc.lines)||!doc.lines.length)throw Error(path+' — нет строк документа')
        out[row.key]=doc.lines.map((l,i)=>walk(row.children,l,path+'['+(i+1)+'].'))
      }else if(row.kind==='object')out[row.key]=walk(row.children,line,path+'.')
      else{
        const [root,prop]=row.source.split('.')
        const value=root==='constant'?row.value:root==='line'?line?.[prop]:prop?doc[root]?.[prop]:doc[root]
        out[row.key]=convert(value,row,path)
      }
    }
    return out
  }
  return walk(spec,null,'')
}
