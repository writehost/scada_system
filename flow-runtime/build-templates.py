from pathlib import Path
import json

out=Path(__file__).resolve().parents[1]/'edi-app/public/flow-templates'
out.mkdir(parents=True,exist_ok=True)
def node(id,typ,z,name,x,y,wires,**kw):
    return dict(id=id,type=typ,z=z,name=name,x=x,y=y,wires=wires,**kw)
def inject(id,z,payload):
    return node(id,'inject',z,'TEST input — edit payload',150,140,[],props=[{'p':'payload'}],payload=json.dumps(payload),payloadType='json',repeat='',crontab='',once=False,onceDelay=0.1)
def debug(id,z,name,x,y):
    return node(id,'debug',z,name,x,y,[],active=True,tosidebar=True,console=False,tostatus=False,complete='true',targetType='full',statusVal='',statusType='auto')
def switch(id,z,name,x,y,property,wires):
    return node(id,'switch',z,name,x,y,wires,property=property,propertyType='msg',rules=[{'t':'true'},{'t':'false'}],checkall='true',repair=False,outputs=2)
def save(name,nodes):
    (out/(name+'.json')).write_text(json.dumps(nodes,ensure_ascii=False,indent=2),encoding='utf-8')

z='receipt-flow'
n=[{'id':z,'type':'tab','label':'Pallet receiving · safe test','disabled':False,'info':'GS1 structure verification only. Test catalogue and cell fixtures are explicit. No WMS writes.'}]
n.append(inject('receipt-input',z,{'datamatrix':'(01)04006381333931(21)SER001','testCatalogue':[{'gtin':'04006381333931','itemCode':'TEST-001','name':'Test product'}],'testCells':[{'id':'TEST-A-01','capacity':10,'used':0}]}))
n[-1]['wires']=[['read-gs1']]
n.extend([
 node('read-gs1','scada-gs1',z,'Read GS1 DataMatrix',350,140,[['verify-code']]),
 node('verify-code','scada-verify-gs1',z,'Verify GS1 structure',590,140,[['valid-switch']]),
 switch('valid-switch',z,'Is structurally valid?',820,140,'payload.valid',[['lookup'],['incident']]),
 node('lookup','scada-test-lookup',z,'TEST: get nomenclature',1060,100,[['cell']]),
 node('cell','scada-test-cell',z,'TEST: suggest storage cell',1060,180,[['accepted']]),
 debug('accepted',z,'Valid result — real Debug',1320,180),
 node('incident','scada-record-event',z,'Record invalid-code incident',1020,300,[['notify']]),
 node('notify','scada-test-notify',z,'TEST: notification',1260,300,[['rejected']]),
 debug('rejected',z,'Invalid result — real Debug',1480,300)
])
save('receiving',n)
z='fefo-flow'
n=[{'id':z,'type':'tab','label':'FIFO / FEFO priority control','info':'Input batch data only. No warehouse mutations.'},inject('stock-event',z,{'selectedBatch':'fresh','batches':[{'id':'old','expiresAt':'2027-01-01'},{'id':'fresh','expiresAt':'2027-06-01'}]})]
n[-1]['wires']=[['priority']]
n.extend([
 node('priority','scada-fefo',z,'Calculate FIFO / FEFO priority',420,140,[['violation']]),
 switch('violation',z,'Fresh stock selected first?',720,140,'payload.violation',[['notify'],['ok']]),
 node('notify','scada-test-notify',z,'TEST: notify warehouse operator',1020,100,[['alert']]),
 debug('alert',z,'FEFO violation',1300,100),debug('ok',z,'Priority respected',1020,220)
])
save('fefo',n)
z='downtime-flow'
n=[{'id':z,'type':'tab','label':'Equipment downtime threshold','info':'Inject payload.running=false to start the native Trigger timer; true resets it. Notification is a test adapter.'},inject('line-event',z,{'running':False})]
n[-1]['wires']=[['line-state']]
n.extend([
 switch('line-state',z,'Line running?',380,140,'payload.running',[['reset'],['threshold']]),
 node('reset','change',z,'Reset downtime timer',640,70,[['threshold']],rules=[{'t':'set','p':'reset','pt':'msg','to':'true','tot':'bool'}],action='',property='',reg=False),
 node('threshold','trigger',z,'Downtime exceeds 5 seconds',690,200,[['record']],op1='',op2='Downtime threshold exceeded',op1type='nul',op2type='str',duration='5',extend=False,overrideDelay=False,units='s',reset='',bytopic='all',topic='topic',outputs=1),
 node('record','scada-record-event',z,'Save downtime event',970,200,[['notify']]),
 node('notify','scada-test-notify',z,'TEST: notify supervisor',1200,200,[['debug']]),
 debug('debug',z,'Downtime event',1420,200)
])
save('downtime',n)
