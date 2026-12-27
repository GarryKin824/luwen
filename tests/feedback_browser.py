"""Interactive integration against an isolated copy of the real application, without external calls."""
import asyncio
import time
import base64
import hashlib
import json
import os
from pathlib import Path
import secrets
import sys
import tempfile

from aiohttp import ClientSession
from aiohttp.test_utils import TestServer
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from playwright.async_api import async_playwright
BASE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(BASE/'src/service'))
from app import Trial, ORIGIN
from ledger import Ledger
SITE=BASE/'dist/site'
HOST='https://garrykin-luwentrial.ms.show'
async def main():
    with tempfile.TemporaryDirectory()as folder:
        out=Path(folder)
        async def model(*args):
            return '先选定两座建筑，再对比相同时间内的使用人数。',10
        trial=Trial(Ledger(out/'local.db'),'unavailable',secrets.token_hex(24),provider=model)
        key=ec.generate_private_key(ec.SECP256R1())
        trial.inbox.owner=key.public_key()
        def store(k,path):
            path.write_bytes(k.private_bytes(serialization.Encoding.DER,serialization.PrivateFormat.PKCS8,
                                            serialization.NoEncryption()))
        store(key,out/'test.key')
        store(ec.generate_private_key(ec.SECP256R1()),out/'other.key')
        async with TestServer(trial.application())as server,ClientSession()as api,async_playwright()as pw:
            b=await pw.chromium.launch(executable_path=os.getenv('CHROME_FOR_TESTING'),headless=True)
            errors=[];requests=[]
            async def route(r):
                req=r.request
                if req.url.startswith(ORIGIN+'/'):
                    path=req.url.split(ORIGIN+'/')[1].split('?')[0]
                    if path in ('','course/','feedback.html','manage.html','series.bin'):
                        if not path or path.endswith('/'):path+='index.html'
                        await r.fulfill(path=SITE/path)
                        return
                if req.url.startswith(HOST+'/'):
                    path=req.url[len(HOST):]
                    headers={k:v for k,v in req.headers.items()if k in ['origin','content-type']}
                    assert headers['origin']==ORIGIN
                    if req.method=='POST':
                        v=req.post_data_json
                        if path=='/feedback/owner':assert set(v)=={'body','signature'}
                        requests.append((path,v))
                    async with api.request(req.method,server.make_url(path),data=req.post_data_buffer,headers=headers)as res:
                        await r.fulfill(status=res.status,headers=dict(res.headers),body=await res.read())
                    return
                errors.append('Unexpected network request');await r.abort()
            async def page(width,mobile=False):
                p=await b.new_page(viewport={'width':width,'height':826},is_mobile=mobile,has_touch=mobile,service_workers='block')
                p.set_default_timeout(6500)
                await p.route('**/*',route)
                p.on('pageerror',lambda e:errors.append(str(e)[:100]))
                return p
            async def check(p,name):
                assert await p.evaluate('()=>document.documentElement.scrollWidth<=innerWidth+1'),name
                if os.getenv('LUWEN_QA_DIR'):
                    await p.screenshot(path=Path(os.environ['LUWEN_QA_DIR'])/(name+'.png'))
            try:
                p=await page(390);a=await page(1240)
                await p.goto(ORIGIN+'/')
                await p.wait_for_selector('.trial-light[data-state=ready]')
                await check(p,'front')
                screenshot=await p.screenshot()
                await p.fill('#q','Do not attach this private question')
                async def submit(trigger,option,txt=''):
                    await p.click(trigger)
                    await p.wait_for_selector('.fb-form')
                    if option:await p.click(option)
                    if txt:await p.fill('#fb-text',txt)
                    await p.click('.fb-go');await p.wait_for_selector('.fb-success')
                    return await p.inner_text('.fb-success')
                msg='<b>Example</b> Check the public column.'
                await p.click('.fb-top')
                await p.click('.fb-go')
                assert await p.inner_text('.fb-error')
                await p.click('[data-tag=field]')
                await p.fill('#fb-text',msg)
                # Exercise native Paste in a headless test browser with a public, empty screenshot.
                await p.context.grant_permissions(['clipboard-read','clipboard-write'],origin=ORIGIN)
                await p.evaluate("""async b=>{
                  const bin=Uint8Array.from(atob(b),x=>x.charCodeAt(0));
                  await navigator.clipboard.write([new ClipboardItem({'image/png':new Blob([bin],{type:'image/png'})})])
                }""",base64.b64encode(screenshot).decode('ascii'))
                await p.focus('#fb-text')
                await p.keyboard.press('Control+v')
                await p.wait_for_selector('.fb-tile img')
                assert await p.input_value('#fb-text')==msg
                assert all(x!='/feedback/submit'for x,_ in requests)
                await p.click('.fb-tile button:first-child')
                await p.wait_for_selector('.fb-zoom img')
                await p.keyboard.press('Escape')
                await check(p,'dialog')
                await p.click('.fb-go');await p.wait_for_selector('.fb-success')
                assert '已加赠' in await p.inner_text('.fb-success')
                assert not any('private question' in str(v) for k,v in requests)
                await p.click('.fb-go');assert 'private question' in await p.input_value('#q')
                await p.click('[data-trial-button]')
                assert '今日 3 + 加赠 1' in await p.inner_text('.trial-credit')
                await check(p,'one-reward')
                await p.keyboard.press('Escape')
                trial.db.clock=lambda: time.time()+125
                await p.fill('#q','2025年厦门岛内每个月的降雨量是多少？')
                await p.click('#ask .submit')
                assert '已加赠'in await submit('[data-mood=good]',None)
                await p.click('.fb-go')
                await p.goto(ORIGIN+'/feedback.html')
                await p.click('[data-rate=fair]');await p.click('.fb-go')
                await p.wait_for_selector('.fb-success');assert '已加赠'in await p.inner_text('.fb-success')
                await p.goto(ORIGIN+'/course/')
                assert '领完'in await submit('footer .fb-entry','[data-rate=poor]')
                await p.click('.fb-go')
                await p.click('[data-trial-button]')
                assert '6 次' in await p.inner_text('[data-choice=high]')
                await p.click('.trial-batches summary')
                assert await p.locator('.trial-batches>div').count()>=2
                await check(p,'benefits')
                await p.keyboard.press('Escape')
                phone=await page(360,True)
                await phone.goto(ORIGIN+'/feedback.html')
                await phone.wait_for_selector('#fb-add')
                file={'name':'private.png','mimeType':'image/png','buffer':screenshot}
                second={'name':'album.png','mimeType':'image/png','buffer':await phone.screenshot()}
                await phone.set_input_files('#fb-files',dict(file,buffer=b'invalid'))
                await phone.wait_for_selector('.fb-error:not(:empty)')
                assert not await phone.locator('.fb-tile').count()
                async with phone.expect_file_chooser() as picker:
                    await phone.click('#fb-add')
                selected=await picker.value
                assert selected.is_multiple()
                await selected.set_files([file,second,file,second])
                await phone.wait_for_selector('.fb-tile:nth-child(3)')
                await phone.wait_for_selector('.fb-go:enabled')
                assert '最多 3' in await phone.inner_text('.fb-error')
                await phone.locator('.fb-remove').first.click()
                assert await phone.locator('.fb-tile').count()==2
                await check(phone,'mobile-images')
                await phone.click('.fb-go')
                await phone.wait_for_selector('.fb-success')
                assert '已加赠' in await phone.inner_text('.fb-success')
                assert len(requests[-1][1]['value']['images'])==2
                assert 'private.png' not in str(requests[-1])
                await phone.close()
                await a.goto(ORIGIN+'/manage.html');assert not await a.is_visible('#inbox')
                await a.set_input_files('#key',out/'other.key')
                await a.wait_for_selector('#alert:not(:empty)')
                assert not await a.is_visible('#inbox')
                await a.set_input_files('#key',out/'test.key')
                await a.wait_for_selector('#cards article')
                assert await a.locator('#cards article').count()==5
                assert msg in await a.inner_text('#cards')
                assert not await a.locator('article p b').count()
                assert await a.locator('.photos img').count()==3
                await a.wait_for_function("()=>[...document.querySelectorAll('.photos img')].every(i=>i.naturalWidth>0)")
                await check(a,'inbox')
                await a.locator('[data-row="5"] [data-photo="0"]').click()
                await a.wait_for_selector('#photo-stage img')
                assert await a.eval_on_selector('#photo-stage img','el=>el.naturalWidth')==360
                await a.click('#next-img');await a.wait_for_selector('#photo-stage img')
                assert await a.eval_on_selector('#photo-stage img','el=>el.naturalWidth')==390
                await a.click('#zoom-img');await a.wait_for_selector('#photo-stage.full')
                await check(a,'large-picture')
                await a.keyboard.press('ArrowLeft');await a.wait_for_selector('#photo-stage img')
                await a.click('#close-img')
                assert not await a.locator('#photo-stage img').count()
                await a.select_option('#category','field');assert await a.locator('#cards article').count()==1
                await a.click('[data-award="1"]')
                await a.fill('#amount','7');await a.click('#dialog button[type=submit]')
                await a.wait_for_selector('#status:not(:empty)')
                await a.click('[data-mark="1"]')
                await a.wait_for_selector('[data-mark="1"]:has-text("恢复待处理")')
                await p.click('[data-trial-button]')
                await p.locator('[data-choice=high]').filter(has_text='13 次').wait_for()
                await p.keyboard.press('Escape')
                await a.click('#create')
                await a.select_option('#kind','daily');await a.fill('#amount','20')
                await check(a,'grant')
                await a.click('#dialog button[type=submit]');await a.wait_for_selector('dialog code')
                code=await a.inner_text('dialog code')
                await a.click('#dialog button:last-child')
                await p.click('[data-trial-button]');await p.click('[data-choice=redeem]')
                await p.fill('.fb-form input',code);await p.click('.fb-go')
                await p.wait_for_selector('.fb-success');await p.click('.fb-go')
                await p.reload();await p.wait_for_selector('.trial-light[data-state=ready]')
                await p.click('[data-trial-button]')
                assert '30 次' in await p.inner_text('[data-choice=high]')
                await p.keyboard.press('Escape')
                await a.click('[data-tab=grants]');await a.wait_for_selector('[data-revoke]')
                await a.locator('[data-revoke]').first.click();await a.click('#dialog button[type=submit]')
                await a.wait_for_selector('#cards .label:has-text("已撤销")')
                await a.click('#exit')
                assert not await a.is_visible('#inbox') and not await a.inner_text('#cards')
                await p.goto(ORIGIN+'/')
                await p.fill('#q','知网');await p.click('#ask .submit');await p.locator('.text-source').first.click()
                await p.locator('#modal [data-fb=database]').click()
                assert await p.inner_text('.fb-source')
                await p.click('[data-close]');assert await p.is_visible('#modal')
                await p.keyboard.press('Escape')
                for width in [320,375,415,600,740,820,1260]:
                    await p.set_viewport_size({'width':width,'height':780})
                    await check(p,'finder-'+str(width))
                assert not errors,errors
                print('OK: paste, mobile picker, preview, remove, image-only send, owner gallery, bonus, issue, redeem, revoke, layout.')
            except Exception:
                print('Page errors:',errors)
                for tab in [p,a]:
                    print('Page',tab.url, (await tab.locator('body').inner_text())[-155:] if not await tab.locator('dialog code').count() else 'generated')
                raise
            finally:await b.close()
if __name__=='__main__':asyncio.run(main())
