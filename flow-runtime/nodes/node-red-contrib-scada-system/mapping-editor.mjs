import {fields,initial,field,importExample,mapDocument,sample,validate} from './mapping-core.mjs'

const mime='application/x-scada-field'
const isLine=k=>k.startsWith('line.')
function el(tag,css='',text=''){
  const e=document.createElement(tag)
  e.className=css
  e.textContent=text
  return e
}
function button(label,fn,css=''){
  const b=el('button',css,label)
  b.type='button'
  b.onclick=fn
  return b
}
function select(options,value,label,onChange){
  const s=el('select')
  s.setAttribute('aria-label',label)
  for(const [key,name] of Object.entries(options))s.add(new Option(name,key))
  s.value=value
  s.onchange=()=>onChange(s.value)
  return s
}
function input(value,label,fn){
  const e=el('input')
  e.type='text'
  e.value=value
  e.setAttribute('aria-label',label)
  e.placeholder=label
  e.oninput=()=>fn(e.value)
  return e
}
export function show(raw,save){
  let rows=raw?JSON.parse(raw):initial()
  const modal=el('dialog')
  modal.setAttribute('aria-label','Конструктор запроса')
  modal.style.cssText='width:min(1480px,96vw);height:92vh;padding:0;border:0;border-radius:16px;background:#f6f6f2;color:#1c302c;box-shadow:0 20px 70px #0004;overflow:hidden;margin:auto'
  document.body.append(modal)
  const host=el('div')
  modal.append(host)
  host.style.height='100%'
  const shadow=host.attachShadow({mode:'open'})
  const css=el('link')
  css.rel='stylesheet'
  css.href=new URL('./mapping.css',import.meta.url).href
  const root=el('section','shell')
  shadow.append(css,root)
  const head=el('header')
  const title=el('div')
  title.append(el('small','','SCADA FLOW   /   WMS'),el('h2','','Конструктор запроса'))
  const panels=el('div','panels')
  const source=el('aside')
  const center=el('main')
  const preview=el('aside','preview')
  const body=el('div','body')
  const list=el('div','list')
  const code=el('pre')
  const state=el('span','state')
  state.setAttribute('role','status')
  const foot=el('footer')
  const apply=button('Применить схему',()=>{
    try{validate(rows);save(JSON.stringify(rows));modal.close()}catch(e){state.textContent=e.message}
  },'primary')
  const imported=el('section','import')
  imported.hidden=true
  const area=el('textarea')
  area.spellcheck=false
  area.placeholder='{"Номер":"","Товары":[{"Код":"","Количество":0}]}'
  area.setAttribute('aria-label','Пример JSON')
  const issue=el('div','error')
  function toggleImport(open){
    imported.hidden=!open
    panels.hidden=open
    foot.hidden=open
    head.hidden=open
    issue.textContent=''
    if(open)area.focus()
  }
  const impBar=el('div','bar')
  impBar.append(button('Назад',()=>toggleImport(false)),button('Заменить структуру',()=>{
    try{
      rows=importExample(area.value)
      area.value=''
      toggleImport(false)
      render()
    }catch(e){issue.textContent=e.message}
  },'primary'))
  imported.append(el('h2','','Импорт структуры JSON'),el('p','','Вставьте пример от 1С. Оставьте по одному объекту в каждой таблице. Значения примера будут отброшены. Проверьте подставленные поля перед сохранением.'),area,issue,impBar)
  head.append(title,button('Вставить JSON',()=>toggleImport(true)),button('Закрыть',()=>modal.close()))
  const search=input('','Поиск реквизита',renderFields)
  source.append(el('h3','','Поля документа'),search,list)
  const top=el('div','bar')
  top.append(el('h3','','Структура JSON'),button('+ Поле',()=>add(rows,'value')),button('+ Объект',()=>add(rows,'object')),button('+ Таблица',()=>add(rows,'lines')))
  center.append(top,el('p','','Перетащите реквизит на источник или выберите его из списка. Звёздочка отмечает обязательное поле.'),body)
  const copy=button('Копировать',async()=>{
    try{await navigator.clipboard.writeText(code.textContent);copy.textContent='Скопировано'}catch{state.textContent='Выделите текст предпросмотра и скопируйте вручную.'}
  })
  const pr=el('div','bar')
  pr.append(el('h3','','Предпросмотр'),copy)
  preview.append(pr,el('p','','Тестовый документ · 2 позиции'),code)
  panels.append(source,center,preview)
  foot.append(state,button('Отмена',()=>modal.close()),apply)
  root.append(head,panels,foot,imported)
  function renderFields(){
    list.replaceChildren()
    const q=search.value.toLowerCase()
    for(const line of [false,true]){
      const group=el('div','group')
      for(const [k,v] of Object.entries(fields)){
        if(isLine(k)!==line||!(v+' '+k).toLowerCase().includes(q))continue
        const src=el('div','source',v)
        src.title=k
        src.draggable=true
        src.ondragstart=e=>{e.dataTransfer.setData(mime,k);e.dataTransfer.effectAllowed='copy'}
        group.append(src)
      }
      if(group.childElementCount)list.append(el('small','',line?'Строки товаров':'Реквизиты'),group)
    }
  }
  function update(){
    copy.textContent='Копировать'
    try{
      const data=mapDocument(rows,sample)
      code.textContent=JSON.stringify(data,null,2)
      state.textContent='Схема проверена на примере'
      state.className='state'
      apply.disabled=copy.disabled=false
    }catch(e){
      state.textContent=e.message
      state.className='state error'
      code.textContent='Заполните поля для предпросмотра'
      apply.disabled=copy.disabled=true
    }
  }
  function add(items,kind){
    items.push(kind==='value'?field(''):{kind,key:'',children:[field('')]})
    render()
    const blank=[...body.querySelectorAll('input.key')].find(e=>!e.value)
    blank?.focus()
  }
  function tree(parent,items,inLine){
    items.forEach((row,index)=>{
      const box=el('section','row')
      const bar=el('div','bar')
      const key=input(row.key,'Имя поля',v=>{row.key=v;update()})
      key.className='key'
      bar.append(key)
      if(row.kind==='value'){
        function assign(v){
          if(row.source==='constant' && v!=='constant')row.value=''
          row.source=v
          if(v && v!=='constant')row.required=true
          render()
        }
        const options={'':'Выбрать источник',constant:'Постоянное значение'}
        for(const [k,v] of Object.entries(fields))if(!isLine(k)||inLine)options[k]=v
        const dest=select(options,row.source,'Источник '+row.key,assign)
        dest.className=row.source?'mapped':'empty'
        box.ondragover=e=>{
          if(e.dataTransfer.types.includes(mime)){
            e.preventDefault()
            box.classList.add('over')
          }
        }
        box.ondragleave=()=>box.classList.remove('over')
        box.ondrop=e=>{
          e.preventDefault()
          box.classList.remove('over')
          const k=e.dataTransfer.getData(mime)
          if(!Object.hasOwn(fields,k))return
          if(isLine(k)&&!inLine){state.textContent='Поля строки переносятся только внутрь таблицы.';return}
          assign(k)
        }
        const req=button('✱',()=>{row.required=!row.required;render()},row.required?'required':'')
        req.title='Обязательное поле'
        req.setAttribute('aria-label',req.title+' '+row.key)
        req.setAttribute('aria-pressed',String(row.required))
        bar.append(dest,req)
      }else{
        bar.append(el('span','tag',row.kind==='lines'?'По строкам WMS':'Объект'))
      }
      const del=button('×',()=>{items.splice(index,1);render()},'remove')
      del.setAttribute('aria-label','Удалить '+row.key)
      bar.append(del)
      box.append(bar)
      const sub=el('div','bar sub')
      if(row.kind==='value'){
        if(row.source==='constant')sub.append(input(row.value,'Значение',v=>{row.value=v;update()}))
        sub.append(select({auto:'Исходный тип',text:'Текст',number:'Число',boolean:'Да / нет'},row.format,'Тип '+row.key,v=>{row.format=v;update()}))
      }else{
        const line=inLine||row.kind==='lines'
        const kids=el('div','kids')
        tree(kids,row.children,line)
        box.append(kids)
        sub.append(button('+ Поле',()=>add(row.children,'value')),button('+ Объект',()=>add(row.children,'object')))
        if(!line)sub.append(button('+ Таблица',()=>add(row.children,'lines')))
      }
      box.append(sub)
      parent.append(box)
    })
  }
  function render(){
    const y=body.scrollTop
    body.replaceChildren()
    tree(body,rows,false)
    body.scrollTop=y
    update()
  }
  renderFields()
  render()
  modal.onclose=()=>modal.remove()
  modal.showModal()
}
