import unittest
from fund_display_names import with_display_name, overrides
from fund_views import public_fund, light_fund, detail_payload, light_payload

key='ins:11540236653207133'
src={'_rasadIdentityKey':key,'regNo':'12346','insCode':'11540236653207133','name':'املای معیوب از منبع','smallSymbolName':'اندوخته داریوش','fundSize':4200000000000,'cancelNav':10167}
class DisplayNameTests(unittest.TestCase):
 def test_provider_name_cannot_change_published_alias(self):
  for x in ('نمونهٔ فیپیران','نمونهٔ تی‌اس‌ای'):
   item={**src,'name':x}
   self.assertEqual(public_fund(item)['name'],'اندوخته داریوش')
   self.assertEqual(item['name'],x)
  self.assertEqual(light_fund(src)['name'],'اندوخته داریوش')
 def test_stable_identity_check_and_metadata(self):
  for row in ({**src,'regNo':'11983'}, {**src,'_rasadIdentityKey':'reg:11983','name':'خزانه داریوش'}):
   self.assertEqual(public_fund(row)['name'],row['name'])
  x=public_fund(src);self.assertEqual(x['fundSize'],src['fundSize'])
  self.assertIn('در اوراق بهادار',x['_rasadRegisteredName'])
 def test_unmapped_new_fund_uses_its_own_catalog_name(self):
  self.assertEqual(with_display_name({'regNo':'9999','name':'صندوق جدید'},'reg:9999')['name'],'صندوق جدید')
  self.assertIn(key,overrides())

