"""Site-wide browser isolation for the workspace, separate from the public landing CSP."""
from starlette.datastructures import MutableHeaders
from starlette.responses import PlainTextResponse
from starlette.middleware.gzip import GZipMiddleware

APP_CSP = (
    "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; "
    "script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; "
    "img-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'self' blob:; "
    "connect-src 'self' blob:; form-action 'self'"
)


class BrowserPolicy:
    def __init__(self, app, private=False):
        self.app=app
        self.compressed=GZipMiddleware(app, minimum_size=1500,compresslevel=5)
        self.private=private

    async def __call__(self,scope,receive,send):
        if scope['type']!='http':
            return await self.app(scope,receive,send)
        path=scope['path']
        restricted=path.startswith(('/login','/access','/app','/api/','/index.html','/lectura-ejemplo'))
        if self.private and path.startswith('/api/auth/') and scope['scheme']!='https':
            return await PlainTextResponse("Usa el acceso HTTPS de CHRONA.",status_code=400,
                                           headers={'Cache-Control':'no-store'})(scope,receive,send)

        async def guarded(message):
            if message['type']=='http.response.start':
                h=MutableHeaders(scope=message)
                h['X-Content-Type-Options']='nosniff'
                h['Referrer-Policy']='no-referrer'
                h['Permissions-Policy']='microphone=(), geolocation=(), payment=(), camera=(self)'
                h['X-Frame-Options']='DENY'
                h['Cross-Origin-Resource-Policy']='same-origin'
                if restricted:
                    h['Content-Security-Policy']=APP_CSP
                    h['Cross-Origin-Opener-Policy']='same-origin'
                    h['X-Robots-Tag']='noindex, nofollow, noarchive'
                    if path.startswith('/api/') or path.startswith('/login') or path.endswith('.html'):
                        h['Cache-Control']='no-store, max-age=0'
                if (path.startswith(('/app/','/access/')) and path.endswith(('.js','.css')) and
                    scope.get('query_string',b'').startswith(b'v=') and message['status']==200):
                    h['Cache-Control']='private, max-age=86400, immutable'
                if path.startswith('/app/assets/pdf/') and message['status']==200:
                    h['Cache-Control']='private, max-age=3600'
            await send(message)
        # Compress static frontend files and fixed public or synthetic data.
        # Personal API replies, credentials and uploaded documents are excluded.
        public=path in {'/','/app/','/login','/api/reference-data','/api/profiles','/api/clocks',
                        '/api/marker-names','/api/demo-case'}
        static=path.startswith(('/app/','/access/','/js/','/css/')) and path.endswith(('.js','.mjs','.css','.svg','.html'))
        handler=self.compressed if (public or static) and scope.get('method')=='GET' else self.app
        await handler(scope,receive,guarded)

