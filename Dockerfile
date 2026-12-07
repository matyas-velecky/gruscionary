FROM nginx:1.27-alpine

COPY index.html style.css main.js config.js god.jpg /usr/share/nginx/html/

EXPOSE 80
