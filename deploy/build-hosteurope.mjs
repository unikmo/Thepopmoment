import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { businessTitle, businessDescription, businessCss, businessHome, businessLegal, legalBody } from '../lib/business-moment.ts';
const root = fileURLToPath(new URL('./hosteurope-public/',import.meta.url));
fs.mkdirSync(root,{recursive:true});
const write=(file,contents)=>{const target=path.join(root,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,contents);};
const page = (title, body, canonical, script=false) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><meta name="description" content="'+businessDescription+'"><link rel="canonical" href="https://thepopmoment.com'+canonical+'"><meta property="og:title" content="'+title+'"><meta property="og:description" content="'+businessDescription+'"><meta property="og:image" content="https://thepopmoment.com/company-billboard-example.webp"><style>html{scroll-behavior:smooth}body{margin:0}'+businessCss+'</style></head><body>'+body+(script?'<script src="/moment-enquiry.js" defer></script>':'')+'</body></html>';
write('index.html',page(businessTitle,businessHome,'/',true));
for(const [key,item] of Object.entries(businessLegal)) write(key.slice(1)+'/index.html',page(item.title+' | The Pop Moment',legalBody(key),key));
write('404.html',page('Page not found | The Pop Moment',legalBody('/not-found'),'/'));
for(const file of ['company-billboard-example.webp','moment-enquiry.js']) write(file,fs.readFileSync(new URL('../public/'+file,import.meta.url)));
write('robots.txt','User-agent: *\nAllow: /\nSitemap: https://thepopmoment.com/sitemap.xml\n');
write('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/',...Object.keys(businessLegal)].map(p=>'<url><loc>https://thepopmoment.com'+p+'</loc></url>').join('')+'</urlset>');
write('api/health/index.json',JSON.stringify({ok:true,brand:'the_pop_moment',offer:'spotlight_vip',bookingReady:false,mode:'commercial_enquiry'}));
write('.htaccess',`DirectoryIndex index.html
ErrorDocument 404 /404.html
<IfModule mod_rewrite.c>
RewriteEngine On
RewriteRule ^(book|launch|startup-launch|contact)/?$ /#enquire [R=302,NE,L]
RewriteRule ^api/health/?$ api/health/index.json [L]
</IfModule>
<IfModule mod_headers.c>
Header always set X-Content-Type-Options "nosniff"
Header always set Referrer-Policy "strict-origin-when-cross-origin"
Header always set X-Frame-Options "DENY"
Header always set Content-Security-Policy "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; img-src 'self' blob:; media-src blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
</IfModule>
`);
console.log('Host Europe static enquiry release:',root);
