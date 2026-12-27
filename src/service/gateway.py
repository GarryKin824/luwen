"""Send a fixed request over TLS. Consume provider SSE here, never forward private deliberation."""
import asyncio
import email.utils
import json
import re
import time
import aiohttp
from policy import API, valid_answer, normalize_conversation


class Failure(Exception):
    def __init__(self, code, tokens=None, pause=None):
        super().__init__(code)
        self.code, self.tokens, self.pause = code, tokens, pause


def retry_at(value, now):
    try:
        stamp = now + int(value) if value.isdigit() else int(email.utils.parsedate_to_datetime(value).timestamp())
        if now < stamp <= now + 7*86400:
            return stamp
    except (ValueError, TypeError, OverflowError, AttributeError, IndexError):
        pass
    return 0


async def rejection(response):
    now = int(time.time())
    known = retry_at(response.headers.get('Retry-After', ''), now)
    status = response.status
    category = ''
    if status in (402, 403, 429):
        detail = (await response.content.read(12288)).decode('utf-8','ignore').lower()
        if re.search(r'insufficient[_ ](?:fund|balance|credit|quota)|quota[_ ](?:exhausted|exceeded)|payment_required|余额不足|额度[已耗]*尽|用量已达',detail):
            category='exhausted'
    if status==402 or category:
        # A real service retry hint can be shown. A local circuit-breaker
        # delay alone is not proof of an account balance reset.
        raise Failure('exhausted',0,('exhausted', known or now+300, known))
    if status in (401,403):
        raise Failure('paused',0,('paused',now+300,0))
    if status in (429,503):
        raise Failure('busy',0,('busy',known or now+30,known))
    if status in (400,413,422):
        raise Failure('rejected',0)
    raise Failure('upstream',0)


async def consume(response, stage, limit, progress, packet=None):
    output=[]
    size=0
    finish=None
    received=None
    produced=None
    received_done=False
    async for raw in response.content:
        size+=len(raw)
        if size>3000000:
            raise Failure('incomplete',received)
        if not raw.startswith(b'data:'):
            continue
        value=raw[5:].strip()
        if value==b'[DONE]':
            received_done=True
            break
        if not value:
            continue
        try:
            event=json.loads(value)
            if not isinstance(event,dict) or 'error' in event:
                raise Failure('upstream',received)
            usage=event.get('usage') or {}
            total=usage.get('total_tokens')
            if type(total) is int and 0<total<=1000000:
                received=total
            used=usage.get('completion_tokens')
            if type(used) is int:
                produced=used
            if not event.get('choices'):
                continue
            item=event['choices'][0]
            finish=item.get('finish_reason') or finish
            delta=item.get('delta') or {}
            if delta.get('tool_calls') or delta.get('function_call'):
                raise Failure('incomplete',received)
            # Only plain answer text enters the transient answer buffer.
            text=delta.get('content')
            if isinstance(text,str) and text:
                output.append(text)
                progress[0]='writing'
            elif not output:
                progress[0]='thinking'
        except (ValueError,TypeError,KeyError,IndexError,AttributeError,RecursionError):
            raise Failure('incomplete', received) from None
    answer=''.join(output).strip()
    if finish in ('length','max_tokens','max_output_tokens') or (produced is not None and produced>=limit and finish!='stop'):
        raise Failure('length',received)
    if not received_done or finish!='stop':
        raise Failure('incomplete',received)
    if not answer:
        raise Failure('empty',received)
    if packet:
        answer=normalize_conversation(packet, stage, answer)
    if not valid_answer(stage,answer):
        raise Failure('format',received)
    if stage not in ('draft','final','revisit'):
        answer=answer[answer.index('{'):answer.rindex('}')+1]
    return answer, received


async def complete(session, key, packet, stage, progress):
    try:
        async with session.post(API, json=packet, allow_redirects=False, proxy=None,
                                headers={'Authorization':'Bearer '+key,'Accept':'text/event-stream'}) as response:
            if response.status!=200:
                await rejection(response)
            if response.content_type!='text/event-stream':
                raise Failure('upstream')
            answer, tokens = await consume(response,stage,packet['max_tokens'],progress,packet)
            if key in answer:
                raise Failure('format',tokens)
            return answer,tokens
    except asyncio.TimeoutError:
        raise Failure('timeout') from None
    except (aiohttp.ClientError,OSError,ValueError):
        raise Failure('upstream') from None
