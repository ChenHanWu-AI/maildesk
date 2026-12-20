import json, subprocess, sys, ipaddress, socket, csv
from pathlib import Path
from urllib.parse import urljoin,urlsplit,unquote
from urllib.robotparser import RobotFileParser
from concurrent.futures import ThreadPoolExecutor
import requests
from bs4 import BeautifulSoup

def host(url): return (urlsplit(url).hostname or '').lower().removeprefix('www.')
def fetch(url,domain,robots=False):
    for _ in range(4):
        u=urlsplit(url)
        if u.scheme!='https' or host(url)!=domain or u.port or u.username or '.' not in domain: raise ValueError('非同站 HTTPS')
        if not all(ipaddress.ip_address(a[4][0]).is_global for a in socket.getaddrinfo(u.hostname,443)): raise ValueError('非公网')
        if not robots and not rules.can_fetch("BuyerResearch",url): raise ValueError("robots")
        with requests.get(url,headers={'User-Agent':'BuyerResearch/1.0'},timeout=9,stream=True,allow_redirects=False) as r:
            if r.is_redirect:
                url=urljoin(url,r.headers['Location'])
                continue
            if robots and r.status_code==404: return '',url
            r.raise_for_status()
            if not robots and 'html' not in r.headers.get('Content-Type',''): raise ValueError('非网页')
            data=bytearray()
            for chunk in r.iter_content(65536):
                data.extend(chunk)
                if len(data)>3000000: break
            return data.decode('utf8','replace'),url
    raise ValueError('重定向过多')

def page(url,rules):
    if not rules.can_fetch('BuyerResearch',url): raise ValueError('robots 限制')
    html,url=fetch(url,host(url))
    doc=BeautifulSoup(html,'lxml')
    for el in doc.select('script,style,svg,template,[hidden],noscript'): el.decompose()
    links={}
    mail=[]
    for a in doc.select('a[href]'):
        href=a['href'].strip()
        if href.lower().startswith('mailto:'):
            mail.append(unquote(href[7:].split('?')[0]))
        elif href and not href.startswith('#'):
            target=urljoin(url,href).split('#')[0]
            if target.startswith('https://') and host(target)==host(url) and target!=url:
                links[target]=a.get_text(' ',strip=True)[:55]
    body=' '.join(doc.get_text(' ',strip=True).split())
    return dict(url=url,text=body if len(body)<8500 else body[:6500]+' … '+body[-1900:],mailto=mail[:25]),list(links.items())[:100]


url=sys.argv[1]
rules=RobotFileParser()
rules.parse(fetch(urljoin(url,"/robots.txt"),host(url),True)[0].splitlines())
seen=set()
out=[]
for target in sys.argv[1:4]:
    if host(target)!=host(url): continue
    try:
        data,links=page(target,rules)
        if data["url"] in seen or len(data["text"])<60: continue
        seen.add(data["url"])
        links=[[u,label] for u,label in links if not urlsplit(u).query and len(u)<600 and not urlsplit(u).username and not urlsplit(u).port]
        out.append(dict(url=data["url"],text=data["text"],links=links))
    except Exception:
        continue
print(json.dumps(out))
