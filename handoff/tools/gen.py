import re, sys
V = set('aeiouy')  # spelling vowels (y counts as vowel only for nasal check)
GR = ['ounn','enn','ann','onn','inn','ien','ou','an','on','in','ch','ng','nn']
NAS = {'an','on','in','ien'}

def graphemes(w):
    out=[];i=0
    while i<len(w):
        for g in GR:
            if w.startswith(g,i):
                nxt=w[i+len(g):i+len(g)+1]
                if g in NAS and (nxt in V and nxt!='' or nxt=='n'):
                    continue
                out.append(g);i+=len(g);break
        else:
            out.append(w[i]);i+=1
    return out

VOW = {'a','e','i','o','ou','an','on','in','ien','enn','ann','onn','inn','ounn'}
CONS_IPA = {'b':'b','d':'d','f':'f','k':'k','l':'l','m':'m','n':'n','p':'p','s':'s','t':'t','v':'v','z':'z','g':'ɡ','r':'ʁ','y':'j','w':'w','ch':'tʃ','ng':'ŋ','nn':'n','h':'','x':'ks','c':'k','q':'k','j':'ʒ'}
LIQ = {'l','r'}

def closed(gs,i):
    # is the vowel at gs[i] in a closed syllable?
    rest=gs[i+1:]
    if not rest: return False
    if rest[0] in VOW: return False
    if len(rest)==1: return True
    if rest[1] in VOW:
        return False
    # two consonants: onset cluster C + l/r keeps syllable open
    if rest[1] in LIQ and rest[0] not in LIQ|{'y','w'}: return False
    if rest[1] in ('y','w') and rest[0] not in ('y','w'): return False
    return True

def ipa_word(w):
    gs=graphemes(w);o=''
    for i,g in enumerate(gs):
        if g=='e': o+='ɛ' if closed(gs,i) else 'e'
        elif g=='o': o+='ɔ' if closed(gs,i) else 'o'
        elif g=='i': o+='j' if (i+1<len(gs) and gs[i+1] in VOW and i>0 and gs[i-1] not in VOW) else 'i'
        elif g=='a': o+='a'
        elif g=='ou': o+='u'
        elif g=='an': o+='ɑ̃'
        elif g=='on': o+='ɔ̃'
        elif g=='in': o+='ɛ̃'
        elif g=='ien': o+='jɛ̃'
        elif g=='enn': o+='ɛn'
        elif g=='ann': o+='an'
        elif g=='onn': o+='ɔn'
        elif g=='inn': o+='in'
        elif g=='ounn': o+='un'
        else: o+=CONS_IPA.get(g,g)
    return o

def say_word(w):
    gs=graphemes(w);o='';n=len(gs)
    for i,g in enumerate(gs):
        nx=gs[i+1] if i+1<n else ''
        prv=gs[i-1] if i>0 else ''
        last=i==n-1
        if g=='e': o+='è' if closed(gs,i) else 'é'
        elif g=='enn': o+='ène'
        elif g=='ann': o+='anne'
        elif g=='onn': o+='onne'
        elif g=='inn': o+='ine'
        elif g=='ounn': o+='oune'
        elif g=='nn': o+='nne'
        elif g=='w':
            o+='o' if nx=='a' else 'ou'
        elif g=='a': o+='i' if prv=='w' else 'a'
        elif g=='s':
            if prv in VOW and nx in VOW: o+='ss'
            elif last: o+='sse'
            else: o+='s'
        elif g=='g':
            o+='gu' if nx in('e','i','in','ien','enn','inn') else ('gue' if last else 'g')
        elif g=='y':
            if last and prv=='a': o+='ille'
            elif last and prv=='e': o=o[:-1]+'eille'
            elif last and prv=='ou': o+='ille'
            elif last: o+='ye'
            else: o+='y'
        elif g=='ch': o+='tch'
        elif last and g in ('t',): o+='tte'
        elif last and g in ('d','z','p','b','v','m'): o+=g+'e'
        elif last and g=='k': o+='que'
        else: o+=g
    return o

def clean(s):
    s=s.lower().replace('…','').replace('?','').replace('!','').replace('’',"'")
    s=re.sub(r"'(?=nn)", '', s)  # to'nn -> tonn
    s=s.replace("'", ' ').replace('-', ' ')
    return [w for w in s.split() if w]

def ipa(s): return ' '.join(ipa_word(w) for w in clean(s))
def say(s): return ' '.join(say_word(w) for w in clean(s))

if __name__=='__main__':
    for w in sys.argv[1:]: print(w,'|',ipa(w),'|',say(w))
