import test from 'node:test'
import assert from 'node:assert/strict'
import {field,initial,importExample,mapDocument,sample} from '../nodes/node-red-contrib-scada-system/mapping-core.mjs'

test('Пример задаёт структуру, константы добавляются явно',()=>{
  const rows=importExample('{"Номер":"НЕ ПЕРЕНОСИТЬ","Компания":"Пример","Вложенный":{"Склад":1},"Товары":[{"Код":"","Количество":0}]}')
  assert.doesNotMatch(JSON.stringify(rows),/ПЕРЕНОСИТЬ|Пример/)
  assert.throws(()=>mapDocument(rows,sample),/Компания/)
  rows[1]=field('Компания','constant','Тест')
  const result=mapDocument(rows,sample)
  assert.equal(result.Компания,'Тест')
  assert.equal(result.Вложенный.Склад,'DEMO')
  assert.deepEqual(result.Товары,[{Код:'000041',Количество:12},{Код:'000072',Количество:2.5}])
})
test('Обязательные поля, номера строк и преобразования',()=>{
  assert.throws(()=>mapDocument(initial(),{...sample,lines:[sample.lines[0],{}]}),/Товары\[2\].Код/)
  assert.equal(mapDocument(initial(),{...sample,basis:null}).Основание,null)
  const flag={...field('Провести','constant','нет'),format:'boolean'}
  const qty={...field('Масса','constant','0,75'),format:'number'}
  assert.deepEqual(mapDocument([flag,qty],sample),{Провести:false,Масса:0.75})
  assert.throws(()=>mapDocument([{...qty,value:'текст'}],sample),/число/)
})
test('Проверка структуры и разрешённых источников',()=>{
  for(const json of ['{','[]','{"__proto__":{}}','{"a":[{},{}]}','{"a":[{"b":[{}]}]}'])
    assert.throws(()=>importExample(json))
  assert.throws(()=>mapDocument([field('x','line.qty')],sample))
  assert.throws(()=>mapDocument([field('x','password')],sample))
  assert.throws(()=>mapDocument([field('x','siteCode'),field('x','at')],sample))
})
