import { api,btn,dialog,e,field,formatDay,formatTime,loc,modal,t } from './ui.js';

function decimal(value){
  const input=String(value).trim().replace(/[ \u00a0\u202f]/g,'').replace(',','.');
  const match=/^(\d{0,15})(?:\.(\d{0,8}))?$/.exec(input);
  if(!match||(!match[1]&&!match[2])) return null;
  const fraction=match[2]??'';
  return {value:BigInt(match[1]+fraction),scale:10n**BigInt(fraction.length)};
}

export function convertAmount(amount,fromRates,toRates,digits){
  const input=decimal(amount);
  const from=fromRates.map(decimal);
  const to=toRates.map(decimal);
  if(!input||[...from,...to].some(rate=>!rate||rate.value<=0n)) return null;
  let numerator=input.value*10n**BigInt(digits);
  let denominator=input.scale;
  for(const rate of from){
    numerator*=rate.value;
    denominator*=rate.scale;
  }
  for(const rate of to){
    numerator*=rate.scale;
    denominator*=rate.value;
  }
  return (numerator+denominator/2n)/denominator;
}

function displayAmount(value,digits){
  const scale=10n**BigInt(digits);
  const whole=(value/scale).toLocaleString(loc());
  const remainder=String(value%scale).padStart(digits,'0').replace(/0+$/,'');
  if(!remainder) return whole;
  const separator=new Intl.NumberFormat(loc()).formatToParts(1.1).find(part=>part.type==='decimal').value;
  return whole+separator+remainder;
}

function factors(from,to,fiat,usdt){
  if(from===to) return [[],[]];
  if([from,to].every(code=>code==='USDT'||code==='USD'))
    return [from,to].map(code=>code==='USD'?[]:usdt?[usdt]:null);
  return [from,to].map(code=>{
    if(code==='UZS') return [];
    if(code==='USDT') return usdt&&fiat.has('USD')?[usdt,fiat.get('USD').rate]:null;
    return fiat.has(code)?[fiat.get(code).rate]:null;
  });
}

export async function openCurrencyConverter(){
  const rates=await api('rates');
  const fiat=new Map(rates.items.map(row=>[row.currency,row]));
  const codes=[...new Set(['USDT','UZS','USD','EUR','RUB',...fiat.keys()])];
  modal('currencyConverter','<div class="fx-calculator stack"><div class="form-grid">'+
    field('amount','amount','',{wide:true,inputMode:'decimal'})+
    field('from','convertFrom','USDT',{list:codes})+field('to','convertTo','UZS',{list:codes})+
    (rates.usdt?'':'<div class="field wide fx-manual" hidden>'+
      field('quote','manualUsdtQuote','',{inputMode:'decimal'})+'</div>')+
    '</div><div class="fx-result"><div><span>'+e(t('converterResult'))+'</span><output aria-live="polite">—</output></div>'+
    btn('swapCurrencies','',{style:'flat limit'})+'</div><p class="hint fx-sources"></p></div>');
  const root=dialog().querySelector('.fx-calculator');
  const amount=root.querySelector('[name=amount]');
  const from=root.querySelector('[name=from]');
  const to=root.querySelector('[name=to]');
  const quote=root.querySelector('[name=quote]');
  const output=root.querySelector('output');
  const sources=root.querySelector('.fx-sources');
  function update(){
    const pair=[from.value,to.value];
    const market=from.value!==to.value&&pair.includes('USDT');
    const manual=quote?decimal(quote.value):null;
    if(quote) root.querySelector('.fx-manual').hidden=!market;
    const usdt=rates.usdt?.usd_rate??(manual?.value>0n?quote.value:null);
    const [source,target]=factors(...pair,fiat,usdt);
    const digits=to.value==='USDT'?6:2;
    const result=source&&target?convertAmount(amount.value,source,target,digits):null;
    if(result!==null) output.textContent=displayAmount(result,digits)+' '+to.value;
    else if(!source||!target) output.textContent=t('ratesUnavailable');
    else output.textContent=amount.value.trim()?t('invalidConverterAmount'):'—';

    const trace=[];
    if(from.value!==to.value&&!pair.every(code=>code==='USDT'||code==='USD')){
      const rows=pair.map(code=>fiat.get(code==='USDT'?'USD':code)).filter(Boolean);
      const dates=[...new Set(rows.map(row=>formatDay(row.rate_date)))];
      if(rows.length) trace.push(t('exchangeRates')+' · '+dates.join(' / ')+(rates.stale?' · '+t('stale'):''));
    }
    if(market){
      if(rates.usdt) trace.push(t('marketQuote')+' · '+rates.usdt.source+' · '+formatDay(rates.usdt.quoted_at)+' '+
        formatTime(rates.usdt.quoted_at)+(rates.usdt.stale?' · '+t('stale'):''));
      else trace.push(t(usdt?'manualUsdtQuote':'usdtUnavailable'));
    }
    sources.textContent=trace.join(' | ');
  }
  root.addEventListener('input',update);
  root.addEventListener('change',update);
  root.querySelector('.fx-result button').addEventListener('click',()=>{
    [from.value,to.value]=[to.value,from.value];
    update();
  });
  update();
  amount.focus();
}
