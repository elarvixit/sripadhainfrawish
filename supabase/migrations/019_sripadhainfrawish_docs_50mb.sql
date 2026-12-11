-- Documents: allow files up to 50 MB (was 25 MB).
update storage.buckets
   set file_size_limit = 52428800
 where id = 'sripadhainfrawish-documents';
